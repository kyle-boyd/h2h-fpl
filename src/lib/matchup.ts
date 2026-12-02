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
  type Fixture,
  type GameEvent,
  type StandingRow,
} from "./fpl/parse";
import { provisionalBonus } from "./fpl/bonus";
import { availability, blendedPerFixture, remainingProjection, type BasePick, type Histories, type PlayerProj } from "./fpl/project";
import { leagueStakes, liveTable, modeFor, type Stake, type LiveMatch, type TableRow } from "./table";
export { modeFor };
export type { LiveMatch, TableRow };
import { groupMatchup, scoreTeam, type MatchupGroups, type ScoredTeam } from "./fpl/score";

import type { Mode } from "./table";
export type { Mode };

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
  /** Standings with this gameweek's live results added, when they are not in FPL's table yet. */
  table: TableRow[];
  tableIsLive: boolean;
  matches: LiveMatch[];
  /** null when no entry chosen yet, or entry has a bye/average this week. */
  matchup: {
    matchId: number;
    me: Side;
    them: Side;
    groups: MatchupGroups | null;
  } | null;
  /** Live: points each side is projected to finish on. */
  projectedFinal: { me: number; them: number } | null;
  /** Prep mode data (likely XIs from last gameweek). */
  prep: PrepData | null;
  meMissing: "noEntry" | "notInLeague" | null;
  notes: string[];
  fetchedAt: string;
}

export class ViewError extends Error {}

export interface PrepSide {
  base: BasePick[];
  /** Gameweek the likely XI was taken from. */
  fromGw: number;
  /** In tenths of a million, as of the end of that gameweek. */
  bank: number | null;
  note: string | null;
}
export interface PrepData {
  players: PlayerProj[];
  me: PrepSide | null;
  them: PrepSide | null;
  stakes: Stake[];
  windowGws: number[];
  minPlay: Record<1 | 2 | 3 | 4, number>;
}

/** Last 5 finished gameweeks before `gw`: points and fixtures per player. Immutable, cached a day. */
/** One finished gameweek: [points, fixtures] per player. Immutable, cached a day per gameweek. */
const loadGwSummary = (id: number) =>
  unstable_cache(
    async () => {
      const raw = await fplGet(`/event/${id}/live/`, 0);
      const out: Record<number, [number, number]> = {};
      if (raw) for (const p of parseLive(raw).values()) out[p.id] = [p.totalPoints, p.explain.length];
      return out;
    },
    ["fpl-gw-summary", String(id)],
    { revalidate: TTL.picksFinished },
  )();

/**
 * Points and fixtures per player over the last 5 finished gameweeks before `gw`
 * (recent) and over every finished gameweek before it (season).
 */
async function loadHistories(
  gw: number,
  events: GameEvent[],
): Promise<{ recent: Histories; season: Histories; gws: number[] }> {
  const all = events.filter((e) => e.finished && e.id < gw).map((e) => e.id);
  const gws = all.slice(-5);
  const summaries = await mapLimit(all, 4, loadGwSummary);
  const recent: Histories = {};
  const season: Histories = {};
  summaries.forEach((sum, i) => {
    const isRecent = gws.includes(all[i]);
    for (const [id, [pts, fx]] of Object.entries(sum)) {
      const s = (season[Number(id)] ??= { points: 0, fixtures: 0 });
      s.points += pts;
      s.fixtures += fx;
      if (isRecent) {
        const r = (recent[Number(id)] ??= { points: 0, fixtures: 0 });
        r.points += pts;
        r.fixtures += fx;
      }
    }
  });
  return { recent, season, gws };
}

function playerProjections(
  boot: Bootstrap,
  hist: { recent: Histories; season: Histories },
  fixtures: Fixture[],
  mode: Mode,
): PlayerProj[] {
  const out: PlayerProj[] = [];
  for (const p of boot.players.values()) {
    const fx = fixtures
      .filter((f) => f.homeTeam === p.teamId || f.awayTeam === p.teamId)
      .map((f) => {
        const home = f.homeTeam === p.teamId;
        return {
          opp: boot.teams.get(home ? f.awayTeam : f.homeTeam)?.shortName ?? "?",
          home,
          difficulty: home ? f.homeDifficulty : f.awayDifficulty,
        };
      });
    const pf = blendedPerFixture(hist.recent, hist.season, p.id);
    const avail = availability(p.status, mode === "prep" ? p.chanceNextRound : p.chanceThisRound);
    out.push({
      id: p.id,
      name: p.webName,
      teamShort: boot.teams.get(p.teamId)?.shortName ?? "?",
      position: p.position,
      cost: p.nowCost,
      form: p.form,
      perFixture: Math.round(pf * 100) / 100,
      fixtures: fx,
      availability: avail,
      news: p.news,
      proj: Math.round(pf * fx.length * avail * 10) / 10,
    });
  }
  return out;
}

/** Likely XI for an upcoming gameweek: last gameweek's picks, or the one before a Free Hit. */
async function likelyBase(entryId: number, gw: number): Promise<PrepSide | null> {
  for (const from of [gw - 1, gw - 2]) {
    if (from < 1) break;
    const raw = await fplGet(`/entry/${entryId}/event/${from}/picks/`, TTL.picksFinished);
    if (!raw) continue;
    const p = parsePicks(raw);
    if (p.activeChip === "freehit" && from === gw - 1) continue; // squad reverts after a Free Hit
    return {
      base: p.picks.map((x) => ({ playerId: x.playerId, slot: x.slot, isCaptain: x.isCaptain, isViceCaptain: x.isViceCaptain })),
      fromGw: from,
      bank: p.bank,
      note: from === gw - 2 ? `GW ${gw - 1} was a Free Hit, so this is the GW ${from} team it reverts to.` : null,
    };
  }
  return null;
}

const hasStarted = (t: ScoredTeam | undefined) =>
  !!t && t.picks.some((p) => p.counts && (p.state === "playing" || p.state === "done"));
const playersLeft = (t: ScoredTeam | undefined) => (t ? t.toPlay + t.playing : 0);

async function mapLimit<T, R>(items: T[], limit: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let i = 0;
  const worker = async () => {
    while (i < items.length) {
      const k = i++;
      out[k] = await fn(items[k]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

// bootstrap-static is ~2.4 MB, over Next's 2 MB fetch-cache limit, so fetch it
// uncached and cache a trimmed copy (only the fields the parser reads) instead.
const KEEP = {
  elements: ["id", "web_name", "team", "element_type", "form", "points_per_game", "status",
    "chance_of_playing_this_round", "chance_of_playing_next_round", "news", "selected_by_percent", "now_cost"],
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
      table: [],
      tableIsLive: false,
      matches: [],
      matchup: null,
      projectedFinal: null,
      prep: null,
      meMissing: null,
      notes,
      fetchedAt: new Date().toISOString(),
    };

    // Picks only become public once the deadline passes. In live/review weeks,
    // score every team so all matches and the table use true live scores.
    const scored = new Map<number, ScoredTeam>();
    if (autoMode !== "prep") {
      const picksTtl = event.finished ? TTL.picksFinished : TTL.picksLive;
      const liveRaw = await fplGet(`/event/${gw}/live/`, event.finished ? TTL.picksFinished : TTL.live);
      const live = liveRaw ? parseLive(liveRaw) : new Map();
      const prov = provisionalBonus(fixtures);
      const ids = [...new Set(matches.flatMap((x) => [x.entry1.id, x.entry2.id]).filter((x): x is number => x !== null))];
      const picks = await mapLimit(ids, 4, (id) => fplGet(`/entry/${id}/event/${gw}/picks/`, picksTtl));
      ids.forEach((id, i) => {
        const raw = picks[i];
        if (raw) scored.set(id, scoreTeam(parsePicks(raw), live, fixtures, boot, prov));
      });
    }

    const liveMatches: LiveMatch[] = matches.map((x) => ({
      ...x,
      live1: x.entry1.id !== null ? scored.get(x.entry1.id)?.netPoints ?? x.entry1.points : x.entry1.points,
      live2: x.entry2.id !== null ? scored.get(x.entry2.id)?.netPoints ?? x.entry2.points : x.entry2.points,
      toPlay1: x.entry1.id !== null ? playersLeft(scored.get(x.entry1.id)) : 0,
      toPlay2: x.entry2.id !== null ? playersLeft(scored.get(x.entry2.id)) : 0,
      underway: [x.entry1.id, x.entry2.id].some((id) => id !== null && hasStarted(scored.get(id))),
    }));
    // Projections (last-5 average) for prep, and for live "projected final".
    const needProj = autoMode === "prep" || (autoMode === "live" && entryId !== null);
    const { recent, season, gws } = needProj
      ? await loadHistories(gw, boot.events)
      : { recent: {} as Histories, season: {} as Histories, gws: [] };
    const projPlayers = needProj ? playerProjections(boot, { recent, season }, fixtures, autoMode) : [];

    const { table, tableIsLive } = liveTable(standings.rows, liveMatches, gw, standings.startEvent, autoMode);
    const withLive = { ...base, matches: liveMatches, table, tableIsLive };

    if (entryId === null) return { ...withLive, meMissing: "noEntry" };
    if (!standings.rows.some((r) => r.entryId === entryId)) return { ...withLive, meMissing: "notInLeague" };

    const m = matches.find((x) => x.entry1.id === entryId || x.entry2.id === entryId);
    if (!m) {
      notes.push("No matchup found for this team in this gameweek.");
      return withLive;
    }
    const [mine, theirs] = m.entry1.id === entryId ? [m.entry1, m.entry2] : [m.entry2, m.entry1];
    if (theirs.id === null) {
      notes.push("This week's opponent is the league average (odd number of teams). Not supported yet.");
      return withLive;
    }

    const me: Side = { entryId, teamName: mine.name, managerName: mine.player, team: scored.get(entryId) ?? null };
    const them: Side = { entryId: theirs.id, teamName: theirs.name, managerName: theirs.player, team: scored.get(theirs.id) ?? null };
    if (autoMode !== "prep") {
      if (!me.team) notes.push(`${me.teamName} has no picks for gameweek ${gw}.`);
      if (!them.team) notes.push(`${them.teamName} has no picks for gameweek ${gw}.`);
    }

    let projectedFinal: MatchupView["projectedFinal"] = null;
    if (autoMode === "live" && me.team && them.team) {
      const byId = new Map(projPlayers.map((p) => [p.id, p]));
      const fxMin = new Map(fixtures.map((f) => [f.id, f.minutes]));
      const finalFor = (t: ScoredTeam) =>
        t.netPoints +
        t.picks
          .filter((p) => p.counts)
          .reduce((sum, p) => {
            const pp = byId.get(p.playerId);
            if (!pp) return sum;
            const mult = p.isCaptain ? Math.max(p.multiplier, 2) : 1;
            const left = remainingProjection(
              pp.perFixture,
              pp.availability,
              p.fixtures.map((f) => ({ state: f.state, minutes: fxMin.get(f.fixtureId) ?? 0 })),
              p.minutes,
            );
            return sum + left * mult;
          }, 0);
      projectedFinal = { me: Math.round(finalFor(me.team)), them: Math.round(finalFor(them.team)) };
    }

    let prep: PrepData | null = null;
    if (autoMode === "prep") {
      const [meBase, themBase] = await Promise.all([likelyBase(entryId, gw), likelyBase(theirs.id, gw)]);
      prep = {
        players: projPlayers,
        me: meBase,
        them: themBase,
        stakes: leagueStakes(standings.rows, entryId, theirs.id),
        windowGws: gws,
        minPlay: boot.minPlay,
      };
    }

    return {
      ...withLive,
      projectedFinal,
      prep,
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
