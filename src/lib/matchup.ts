import "server-only";
import { unstable_cache } from "next/cache";
import { FplError, fplGet, TTL } from "./fpl/client";
import {
  ParseError,
  parseBootstrap,
  parseFixtures,
  parseLive,
  parseMatches,
  parsePicks,
  parseStandings,
  type Bootstrap,
  type GameEvent,
  type H2HMatch,
  type StandingRow,
} from "./fpl/parse";
import { groupMatchup, scoreTeam, type MatchupGroups, type ScoredTeam } from "./fpl/score";

export type Mode = "prep" | "live" | "review";

export interface Side {
  entryId: number;
  teamName: string;
  managerName: string;
  team: ScoredTeam | null; // null before the deadline (picks not public yet)
}

export interface MatchupView {
  leagueId: number;
  leagueName: string;
  gw: number;
  events: { id: number; name: string; deadline: string; finished: boolean }[];
  event: GameEvent;
  autoMode: Mode;
  standings: StandingRow[];
  matches: H2HMatch[];
  /** null when no entry chosen yet, or entry has a bye/average this week. */
  matchup: {
    matchId: number;
    me: Side;
    them: Side;
    groups: MatchupGroups | null;
  } | null;
  meMissing: "noEntry" | "notInLeague" | null;
  notes: string[];
  fetchedAt: string;
}

export class ViewError extends Error {}

export function modeFor(ev: GameEvent, now = Date.now()): Mode {
  if (now < Date.parse(ev.deadline)) return "prep";
  if (ev.finished) return "review";
  return "live";
}

// bootstrap-static is ~2.4 MB, over Next's 2 MB fetch-cache limit, so fetch it
// uncached and cache a trimmed copy (only the fields the parser reads) instead.
const KEEP = {
  elements: ["id", "web_name", "team", "element_type", "form", "points_per_game", "status",
    "chance_of_playing_this_round", "news", "selected_by_percent", "now_cost"],
  teams: ["id", "name", "short_name"],
  events: ["id", "name", "deadline_time", "finished", "data_checked", "is_current", "is_next", "is_previous"],
  element_types: ["id", "squad_min_play"],
} as const;

function trimBootstrap(raw: unknown): unknown {
  if (typeof raw !== "object" || raw === null) return raw;
  const o = raw as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const [k, fields] of Object.entries(KEEP)) {
    const list = o[k];
    out[k] = Array.isArray(list)
      ? list.map((r) => (typeof r === "object" && r !== null
          ? Object.fromEntries(fields.map((f) => [f, (r as Record<string, unknown>)[f]]))
          : r))
      : list;
  }
  return out;
}

const cachedBootstrap = (ttl: number) =>
  unstable_cache(async () => trimBootstrap(await fplGet("/bootstrap-static/", 0)), ["fpl-bootstrap-trim", String(ttl)], {
    revalidate: ttl,
  })();

async function loadBootstrap(): Promise<Bootstrap> {
  const boot = parseBootstrap(await cachedBootstrap(TTL.static));
  // Refresh more often in the 24h before a deadline (prices, injury news).
  const next = boot.events.find((e) => e.isNext);
  if (next && Date.parse(next.deadline) - Date.now() < 24 * 3600_000) {
    return parseBootstrap(await cachedBootstrap(TTL.staticNearDeadline));
  }
  return boot;
}

export async function loadMatchup(leagueId: number, gw: number, entryId: number | null): Promise<MatchupView> {
  try {
    const [boot, standingsRaw, matchesRaw, fixturesRaw] = await Promise.all([
      loadBootstrap(),
      fplGet(`/leagues-h2h/${leagueId}/standings/`, TTL.league),
      fplGet(`/leagues-h2h-matches/league/${leagueId}/?event=${gw}`, TTL.league),
      fplGet(`/fixtures/?event=${gw}`, TTL.fixtures),
    ]);
    if (!standingsRaw) throw new ViewError(`League ${leagueId} was not found, or it is not a head to head league.`);
    const event = boot.events.find((e) => e.id === gw);
    if (!event) throw new ViewError(`Gameweek ${gw} does not exist this season.`);

    const standings = parseStandings(standingsRaw);
    const { matches, hasNext } = matchesRaw ? parseMatches(matchesRaw) : { matches: [], hasNext: false };
    const fixtures = fixturesRaw ? parseFixtures(fixturesRaw) : [];
    const notes: string[] = [];
    if (standings.hasNext) notes.push("League has more than one page of teams; only the first page is shown.");
    if (hasNext) notes.push("Only the first page of this gameweek's matches is shown.");

    const autoMode = modeFor(event);
    const base: MatchupView = {
      leagueId,
      leagueName: standings.leagueName,
      gw,
      events: boot.events.map((e) => ({ id: e.id, name: e.name, deadline: e.deadline, finished: e.finished })),
      event,
      autoMode,
      standings: standings.rows,
      matches,
      matchup: null,
      meMissing: null,
      notes,
      fetchedAt: new Date().toISOString(),
    };

    if (entryId === null) return { ...base, meMissing: "noEntry" };
    if (!standings.rows.some((r) => r.entryId === entryId)) return { ...base, meMissing: "notInLeague" };

    const m = matches.find((x) => x.entry1.id === entryId || x.entry2.id === entryId);
    if (!m) {
      notes.push("No matchup found for this team in this gameweek.");
      return base;
    }
    const [mine, theirs] = m.entry1.id === entryId ? [m.entry1, m.entry2] : [m.entry2, m.entry1];
    if (theirs.id === null) {
      notes.push("This week's opponent is the league average (odd number of teams). Not supported yet.");
      return base;
    }

    const me: Side = { entryId, teamName: mine.name, managerName: mine.player, team: null };
    const them: Side = { entryId: theirs.id, teamName: theirs.name, managerName: theirs.player, team: null };

    // Picks only become public once the deadline passes.
    if (autoMode !== "prep") {
      const picksTtl = event.finished ? TTL.picksFinished : TTL.picksLive;
      const [liveRaw, myRaw, theirRaw] = await Promise.all([
        fplGet(`/event/${gw}/live/`, event.finished ? TTL.picksFinished : TTL.live),
        fplGet(`/entry/${entryId}/event/${gw}/picks/`, picksTtl),
        fplGet(`/entry/${theirs.id}/event/${gw}/picks/`, picksTtl),
      ]);
      const live = liveRaw ? parseLive(liveRaw) : new Map();
      if (myRaw) me.team = scoreTeam(parsePicks(myRaw), live, fixtures, boot);
      else notes.push(`${me.teamName} has no picks for gameweek ${gw}.`);
      if (theirRaw) them.team = scoreTeam(parsePicks(theirRaw), live, fixtures, boot);
      else notes.push(`${them.teamName} has no picks for gameweek ${gw}.`);
    }

    return {
      ...base,
      matchup: {
        matchId: m.id,
        me,
        them,
        groups: me.team && them.team ? groupMatchup(me.team, them.team) : null,
      },
    };
  } catch (e) {
    if (e instanceof ViewError) throw e;
    if (e instanceof ParseError) {
      console.error("[matchup] parse failure", e.message);
      throw new ViewError(`FPL data came back in an unexpected shape (${e.message}). The API may have changed.`);
    }
    if (e instanceof FplError) {
      console.error("[matchup] fpl failure", e.status, e.path);
      throw new ViewError(
        e.status === 429 || e.status === 403
          ? "FPL is rate limiting requests right now. Try again in a minute."
          : `Could not reach FPL (${e.message}).`,
      );
    }
    throw e;
  }
}

/** Current gameweek: the one in progress, or the next one if none started. */
export async function currentGw(): Promise<number> {
  const boot = await loadBootstrap();
  const cur = boot.events.find((e) => e.isCurrent);
  const next = boot.events.find((e) => e.isNext);
  // If the current GW is finished and the next deadline is upcoming, show the next one (prep).
  if (cur && !cur.finished) return cur.id;
  return next?.id ?? cur?.id ?? 1;
}
