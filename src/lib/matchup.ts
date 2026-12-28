import "server-only";
import type { VoiceData } from "./voice";
import { unstable_cache } from "next/cache";
import { FplError, fplGet, TTL } from "./fpl/client";
import { mark } from "./timing";
import {
  ParseError,
  parseBootstrap,
  parseFixtures,
  parseLive,
  parseMatches,
  parsePicks,
  parseStandings,
  type Bootstrap,
  type EntryPicks,
  type Fixture,
  type LivePlayer,
  type GameEvent,
  type StandingRow,
} from "./fpl/parse";
import { provisionalBonus } from "./fpl/bonus";
import { projectTeam, simTeamFromProj, type BasePick, type PlayerProj } from "./fpl/project";
import { marginStats, simulateTeams, winChance, type SimTeam } from "./fpl/sim";
import { buildTimeline, type Timeline } from "./timeline";
import { loadRecording } from "./recorder";
import { kickoffSimTeam, liveSimTeam, loadModel, matchClock, playerProjections } from "./projections";
import { allPlay } from "./review";
import { leagueStakes, liveTable, modeFor, type Stake, type LiveMatch, type TableRow } from "./table";
import { loadSchedule, RECENT_WEEKS, runIn, type RunIn } from "./runin";
export { modeFor };
export type { LiveMatch, TableRow };
import { fixtureState, groupMatchup, scoreTeam, type MatchupGroups, type ScoredTeam } from "./fpl/score";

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
  /** Set by the page when the viewer is not in this matchup: both sides are named instead of "you" and "them". */
  voice?: VoiceData;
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
  projectedFinal: {
    me: { mean: number; p10: number; p90: number };
    them: { mean: number; p10: number; p90: number };
    /** Final margin, you minus them, from the same simulated games. */
    margin: { mean: number; p10: number; p90: number };
    winChance: number;
  } | null;
  /** Live and review: win chance after each kickoff slot. */
  timeline: (Timeline & { now: number | null }) | null;
  /** Review: projection at the deadline with the teams actually picked, vs what happened. */
  review: {
    kickoff: { me: { mean: number; p10: number; p90: number }; them: { mean: number; p10: number; p90: number }; margin: { mean: number; p10: number; p90: number }; winChance: number } | null;
    /** Your score against every other team's this week. */
    allPlay: { beat: number; drew: number; lost: number; of: number };
    /** Expected points per player at the deadline (both sides' picks). */
    expected: Record<number, number>;
    /** How many earlier gameweeks the projection learned from. */
    basedOnGws: number;
  } | null;
  /** Live: Premier League matches still to finish that involve either side, in kickoff order. */
  stillToPlay: StillToPlay[] | null;
  /**
   * Live: expected points not tied to a match still to play, e.g. a bench player
   * who already scored coming on as an autosub, or the armband passing to the vice.
   */
  stillToPlayOther: { me: number; them: number } | null;
  /** Last 5 H2H results per team before this gameweek, oldest first. */
  form: FormRow[];
  /** Live: simulation inputs so the browser can re-run "what if he scores". */
  whatIf: WhatIfData | null;
  /** Prep mode data (likely XIs from last gameweek). */
  prep: PrepData | null;
  /** Projected finals and win chances for every match this week (prep and live weeks). */
  odds: Record<number, MatchOdds> | null;
  /** Prep only: this team's next few head to head games and how hard each looks. */
  runIn: RunIn | null;
  meMissing: "noEntry" | "notInLeague" | null;
  notes: string[];
  fetchedAt: string;
}

/** A problem to show the visitor in plain words. `kind` decides which ways out the error page offers. */
export type ViewErrorKind = "league" | "gw" | "fpl" | "data";
export class ViewError extends Error {
  constructor(message: string, public kind: ViewErrorKind = "data") {
    super(message);
  }
}

/** Plain-words ViewError for a failed FPL call or unexpected FPL data. */
export function fplViewError(e: unknown): ViewError | null {
  if (e instanceof ViewError) return e;
  if (e instanceof ParseError)
    return new ViewError("FPL sent back data this app does not recognise. FPL may have changed something on their side, so this needs a fix here.", "data");
  if (e instanceof FplError)
    return new ViewError(
      e.status === 429 || e.status === 403
        ? "FPL is getting too many requests right now. Try again in a minute."
        : "FPL is not responding right now. This usually lasts a few minutes, often while FPL updates scores. Try again shortly.",
      "fpl",
    );
  return null;
}

export interface WhatIfPlayer {
  id: number;
  name: string;
  teamShort: string;
  oppShort: string;
  pos: 1 | 2 | 3 | 4;
  /** Current multiplier on each side (0 = on the bench, not counting); null = not in that team. */
  multMe: number | null;
  multThem: number | null;
  /** Fixture-team key of his own team and of the team he is playing against (next or current game). */
  ownKey: string;
  oppKey: string;
  /** His team has not conceded yet in that game (a clean sheet is still possible). */
  csPossible: boolean;
  playing: boolean;
}
export interface StillToPlaySide {
  players: { id: number; name: string; counts: boolean; multiplier: number }[];
  /** Expected points still to come from this match, after autosubs and captaincy. */
  expected: number;
}
export interface StillToPlay {
  fixtureId: number;
  kickoff: string | null;
  state: "notStarted" | "playing";
  minute: number;
  home: string;
  away: string;
  homeScore: number | null;
  awayScore: number | null;
  me: StillToPlaySide;
  them: StillToPlaySide;
}
/** A match's projected final score and win chances (draws split), keyed by match id. */
export interface MatchOdds {
  p1: number;
  p2: number;
  win1: number;
  win2: number;
}

export interface FormRow {
  entryId: number;
  name: string;
  results: { gw: number; result: "W" | "D" | "L"; pf: number; pa: number; opp: string }[];
  avg: number;
}

export interface WhatIfData {
  teams: [SimTeam, SimTeam];
  players: WhatIfPlayer[];
  runs: number;
  seed: number;
}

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

const oddsMemo = new Map<string, { expires: number; value: Promise<Record<number, MatchOdds>> }>();

/**
 * Every match's projected final and win chances. Before the deadline each team is projected from its last
 * gameweek's picks, exactly as the Prep page does (same runs and seed, so a team's own match agrees with its Prep
 * numbers). While live, from the true live scores. Kept for 5 minutes before the deadline, 30 seconds while live.
 */
async function matchOdds(
  leagueId: number, gw: number, mode: Mode, matches: LiveMatch[], projPlayers: PlayerProj[], boot: Bootstrap,
  fixtures: Fixture[], scored: Map<number, ScoredTeam>, live: Map<number, LivePlayer> | null,
): Promise<Record<number, MatchOdds> | null> {
  if (mode === "review") return null;
  if (mode === "live" && !live) return null;
  const key = mode === "prep"
    ? `prep|${leagueId}|${gw}|${Math.floor(Date.now() / 300_000)}`
    : `live|${leagueId}|${gw}|${Math.floor(Date.now() / 30_000)}|${matches.map((x) => `${x.live1}-${x.live2}-${x.toPlay1}-${x.toPlay2}`).join(",")}`;
  const hit = oddsMemo.get(key);
  if (hit && hit.expires > Date.now()) return { ...(await hit.value) };
  const value = (async () => {
    const byId = new Map(projPlayers.map((p) => [p.id, p]));
    const out: Record<number, MatchOdds> = {};
    const pairs = matches.filter((x) => x.entry1.id !== null && x.entry2.id !== null) as (LiveMatch & { entry1: { id: number }; entry2: { id: number } })[];
    let teamsFor: (id: number) => SimTeam | null;
    if (mode === "prep") {
      const ids = pairs.flatMap((x) => [x.entry1.id, x.entry2.id]);
      const bases = await mapLimit(ids, 4, (id) => likelyBase(id, gw));
      const baseById = new Map(ids.map((id, i) => [id, bases[i]]));
      teamsFor = (id) => {
        const b = baseById.get(id);
        return b ? simTeamFromProj(projectTeam(b.base, byId, boot.minPlay), boot.minPlay) : null;
      };
    } else {
      teamsFor = (id) => {
        const t = scored.get(id);
        return t ? liveSimTeam(t, byId, fixtures, live!, boot) : null;
      };
    }
    for (const x of pairs) {
      const a = teamsFor(x.entry1.id), b = teamsFor(x.entry2.id);
      if (!a || !b) continue;
      // Prep simulates [team, opponent, team] like the Prep page, so the draws line up with its numbers.
      const [r1, r2] = mode === "prep" ? simulateTeams([a, b, a], 2500, gw) : simulateTeams([a, b], 2000, gw);
      const w = winChance(r1, r2);
      out[x.id] = { p1: Math.round(r1.mean), p2: Math.round(r2.mean), win1: w, win2: 1 - w };
    }
    return out;
  })();
  oddsMemo.set(key, { expires: Date.now() + (mode === "prep" ? 300_000 : 30_000), value });
  value.catch(() => oddsMemo.delete(key));
  for (const [k, e] of oddsMemo) if (e.expires <= Date.now()) oddsMemo.delete(k);
  return { ...(await value) };
}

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

// The parsed player database, kept in this server's memory: reading it from Vercel's shared cache (~200 KB) and
// parsing it took a noticeable share of every page. Refreshed after a minute, so the shared cache's own timing
// (an hour, five minutes near a deadline) still decides how fresh it is.
const bootMemo = new Map<number, { expires: number; value: Promise<Bootstrap> }>();
function bootstrapFor(ttl: number): Promise<Bootstrap> {
  const hit = bootMemo.get(ttl);
  if (hit && hit.expires > Date.now()) return hit.value;
  const value = cachedBootstrap(ttl).then(parseBootstrap);
  bootMemo.set(ttl, { expires: Date.now() + 60_000, value });
  value.catch(() => bootMemo.delete(ttl));
  return value;
}

export async function loadBootstrap(): Promise<Bootstrap> {
  const boot = await bootstrapFor(TTL.static);
  // Refresh more often in the 24h before a deadline (prices, injury news).
  const next = boot.events.find((e) => e.isNext);
  if (next && Date.parse(next.deadline) - Date.now() < 24 * 3600_000) {
    return bootstrapFor(TTL.staticNearDeadline);
  }
  return boot;
}

type LiveOut = {
  projectedFinal: MatchupView["projectedFinal"];
  whatIf: WhatIfData | null;
  stillToPlay: StillToPlay[] | null;
  stillToPlayOther: MatchupView["stillToPlayOther"];
  timeline: MatchupView["timeline"];
};
const liveMemoMap = new Map<string, { expires: number; value: LiveOut }>();
/** Live-week simulation results, kept in this server's memory for a minute (keys also change every 30 seconds). */
function liveMemo(key: string, compute: () => LiveOut): LiveOut {
  const now = Date.now();
  const hit = liveMemoMap.get(key);
  if (hit && hit.expires > now) return hit.value;
  const value = compute();
  liveMemoMap.set(key, { expires: now + 60_000, value });
  if (liveMemoMap.size > 100) for (const [k, e] of liveMemoMap) if (e.expires <= now) liveMemoMap.delete(k);
  return value;
}

type ReviewOut = { review: MatchupView["review"]; timeline: MatchupView["timeline"] };
const reviewMemo = new Map<string, Promise<ReviewOut>>();
/** Finished-week review results: in this server's memory first, then Next's data cache (shared across servers). */
function reviewCache(key: string, compute: () => Promise<ReviewOut>): Promise<ReviewOut> {
  const hit = reviewMemo.get(key);
  if (hit) return hit;
  const p = unstable_cache(compute, ["review-v3", key], { revalidate: TTL.picksFinished })();
  reviewMemo.set(key, p);
  p.catch(() => reviewMemo.delete(key));
  if (reviewMemo.size > 200) reviewMemo.delete(reviewMemo.keys().next().value!);
  return p;
}

export async function loadMatchup(leagueId: number, gw: number, entryId: number | null): Promise<MatchupView> {
  // Checked before asking FPL, which answers an impossible gameweek with an error that reads like an outage.
  if (gw < 1 || gw > 38) throw new ViewError(`There is no gameweek ${gw}. A season has 38 gameweeks.`, "gw");
  try {
    const [boot, standingsRaw, matchesRaw, fixturesRaw] = await Promise.all([
      loadBootstrap(),
      fplGet(`/leagues-h2h/${leagueId}/standings/`, TTL.league),
      fplGet(`/leagues-h2h-matches/league/${leagueId}/?event=${gw}`, TTL.league),
      fplGet(`/fixtures/?event=${gw}`, TTL.fixtures),
    ]);
    mark("FPL basics");
    if (!standingsRaw)
      throw new ViewError(`There is no head to head league with ID ${leagueId}. Check the number in your league's address on the FPL site.`, "league");
    const event = boot.events.find((e) => e.id === gw);
    if (!event) throw new ViewError(`There is no gameweek ${gw}. A season has ${boot.events.length} gameweeks.`, "gw");

    const standings = parseStandings(standingsRaw);
    const { matches, hasNext } = matchesRaw ? parseMatches(matchesRaw) : { matches: [], hasNext: false };
    const fixtures = fixturesRaw ? parseFixtures(fixturesRaw) : [];
    const notes: string[] = [];
    if (standings.hasNext) notes.push("League has more than one page of teams; only the first page is shown.");
    if (hasNext) notes.push("Only the first page of this gameweek's matches is shown.");

    const autoMode = modeFor(event);
    const { form, before, recent } = await loadHistory(leagueId, gw, standings.startEvent, boot.events, standings.rows);
    mark("form");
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
      timeline: null,
      stillToPlay: null,
      stillToPlayOther: null,
      form,
      whatIf: null,
      review: null,
      prep: null,
      runIn: null,
      odds: null,
      meMissing: null,
      notes,
      fetchedAt: new Date().toISOString(),
    };

    // Picks only become public once the deadline passes. In live/review weeks,
    // score every team so all matches and the table use true live scores.
    const scored = new Map<number, ScoredTeam>();
    let liveData: Map<number, LivePlayer> | null = null;
    let provData: ReturnType<typeof provisionalBonus> = new Map();
    const parsedPicks = new Map<number, EntryPicks>();
    if (autoMode !== "prep") {
      const picksTtl = event.finished ? TTL.picksFinished : TTL.picksLive;
      const liveRaw = await fplGet(`/event/${gw}/live/`, event.finished ? TTL.picksFinished : TTL.live);
      const live = liveRaw ? parseLive(liveRaw) : new Map<number, LivePlayer>();
      liveData = live;
      const prov = provisionalBonus(fixtures);
      provData = prov;
      const ids = [...new Set(matches.flatMap((x) => [x.entry1.id, x.entry2.id]).filter((x): x is number => x !== null))];
      const picks = await mapLimit(ids, 4, (id) => fplGet(`/entry/${id}/event/${gw}/picks/`, picksTtl));
      ids.forEach((id, i) => {
        const raw = picks[i];
        if (!raw) return;
        const pk = parsePicks(raw);
        parsedPicks.set(id, pk);
        scored.set(id, scoreTeam(pk, live, fixtures, boot, prov));
      });
    }

    mark("picks");
    const liveMatches: LiveMatch[] = matches.map((x) => ({
      ...x,
      live1: x.entry1.id !== null ? scored.get(x.entry1.id)?.netPoints ?? x.entry1.points : x.entry1.points,
      live2: x.entry2.id !== null ? scored.get(x.entry2.id)?.netPoints ?? x.entry2.points : x.entry2.points,
      toPlay1: x.entry1.id !== null ? playersLeft(scored.get(x.entry1.id)) : 0,
      toPlay2: x.entry2.id !== null ? playersLeft(scored.get(x.entry2.id)) : 0,
      underway: [x.entry1.id, x.entry2.id].some((id) => id !== null && hasStarted(scored.get(id))),
    }));
    // Model projections: prep, live "projected final", and the review luck check.
    const needProj = autoMode === "prep" || entryId !== null;
    const { model, gws } = needProj ? await loadModel(gw, boot.events, boot) : { model: null, gws: [] as number[] };
    mark("model");
    const projPlayers = model ? playerProjections(boot, model, fixtures, autoMode, autoMode === "live" ? liveData : null) : [];
    mark("projections");

    const { table, tableIsLive } = liveTable(before, liveMatches, gw, standings.startEvent, autoMode);
    const odds = model ? await matchOdds(leagueId, gw, autoMode, liveMatches, projPlayers, boot, fixtures, scored, liveData) : null;
    mark("match odds");
    const withLive = { ...base, matches: liveMatches, table, tableIsLive, odds };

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
    let timeline: MatchupView["timeline"] = null;
    const recLog = autoMode !== "prep" && entryId !== null ? await loadRecording(gw) : [];
    if (autoMode !== "prep") mark("recording");
    const recorded =
      recLog.length && parsedPicks.has(entryId!) && parsedPicks.has(them.entryId)
        ? { log: recLog, me: parsedPicks.get(entryId!)!, them: parsedPicks.get(them.entryId)! }
        : null;
    let whatIf: WhatIfData | null = null;
    let stillToPlay: StillToPlay[] | null = null;
    let stillToPlayOther: MatchupView["stillToPlayOther"] = null;
    if (autoMode === "live" && me.team && them.team && liveData) {
      const meTeam = me.team, themTeam = them.team, live = liveData;
      const compute = (): LiveOut => {
        const byId = new Map(projPlayers.map((p) => [p.id, p]));
        const teams: [SimTeam, SimTeam] = [
          liveSimTeam(meTeam, byId, fixtures, live, boot),
          liveSimTeam(themTeam, byId, fixtures, live, boot),
        ];
        const RUNS = 4000;
        const [a, b] = simulateTeams(teams, RUNS, gw);
        const sum = (x: { mean: number; p10: number; p90: number }) => ({
          mean: Math.round(x.mean),
          p10: Math.round(x.p10),
          p90: Math.round(x.p90),
        });
        const pf = { me: sum(a), them: sum(b), margin: sum(marginStats(a, b)), winChance: Math.round(winChance(a, b) * 100) / 100 };
        const keySum = (x: Record<string, number>) => Object.values(x).reduce((s, v) => s + v, 0);
        const r1 = (x: number) => Math.round(x * 10) / 10;
        const tl = buildTimeline({ me: meTeam, them: themTeam, fixtures, live, prov: provData, projById: byId, boot, runs: RUNS, seed: gw, recorded });
        return {
          projectedFinal: pf,
          whatIf: { teams, players: whatIfPlayers(meTeam, themTeam, teams, fixtures, boot), runs: RUNS, seed: gw },
          stillToPlay: buildStillToPlay(meTeam, themTeam, a.byKey, b.byKey, fixtures, live, boot),
          stillToPlayOther: { me: r1(a.mean - meTeam.netPoints - keySum(a.byKey)), them: r1(b.mean - themTeam.netPoints - keySum(b.byKey)) },
          timeline: { ...tl, now: tl.slotsLeft > 0 ? pf.winChance : null },
        };
      };
      // The simulations take about half a second. FPL's live data only refreshes every 30 seconds, so reuse the
      // result within that window; any change in points or minutes makes a new key and a fresh run at once.
      const pickState = (t: ScoredTeam) => t.picks.map((p) => `${p.playerId}:${p.contribution}:${p.minutes}:${p.state}`).join(",");
      const out = liveMemo(
        [gw, entryId, them.entryId, recLog.length, Math.floor(Date.now() / 30_000), pickState(meTeam), pickState(themTeam)].join("|"),
        compute,
      );
      ({ projectedFinal, whatIf, stillToPlay, stillToPlayOther, timeline } = out);
      if (odds && projectedFinal) {
        const flip = m.entry1.id !== entryId;
        const [p1, p2] = flip ? [projectedFinal.them.mean, projectedFinal.me.mean] : [projectedFinal.me.mean, projectedFinal.them.mean];
        const w = projectedFinal.winChance;
        odds[m.id] = { p1, p2, win1: flip ? 1 - w : w, win2: flip ? w : 1 - w };
      }
    }

    if (autoMode === "live") mark("live sims");
    let review: MatchupView["review"] = null;
    if (autoMode === "review" && me.team && them.team) {
      const meTeam = me.team, themTeam = them.team;
      const compute = async () => {
        let tl: MatchupView["timeline"] = null;
        const byId = new Map(projPlayers.map((p) => [p.id, p]));
        const [a, b] = simulateTeams([kickoffSimTeam(meTeam, byId, boot), kickoffSimTeam(themTeam, byId, boot)], 4000, gw);
        const sum = (x: { mean: number; p10: number; p90: number }) => ({ mean: Math.round(x.mean), p10: Math.round(x.p10), p90: Math.round(x.p90) });
        const expected: Record<number, number> = {};
        if (gws.length) for (const p of [...meTeam.picks, ...themTeam.picks]) expected[p.playerId] = byId.get(p.playerId)?.proj ?? 0;
        const others = liveMatches.flatMap((x) => [
          x.entry1.id !== entryId && x.entry1.id !== null ? x.live1 : null,
          x.entry2.id !== entryId && x.entry2.id !== null ? x.live2 : null,
        ]).filter((x): x is number => x !== null);
        if (gws.length && liveData)
          tl = { ...buildTimeline({ me: meTeam, them: themTeam, fixtures, live: liveData, prov: provData, projById: byId, boot, runs: 4000, seed: gw, recorded }), now: null };
        const rv: MatchupView["review"] = {
          kickoff: gws.length ? { me: sum(a), them: sum(b), margin: sum(marginStats(a, b)), winChance: Math.round(winChance(a, b) * 100) / 100 } : null,
          allPlay: allPlay(meTeam.netPoints, others),
          expected,
          basedOnGws: gws.length,
        };
        return { review: rv, timeline: tl };
      };
      // A finished week's review never changes, and its simulations take about half a second, so keep the result.
      // The key holds everything it depends on that could still move (scores, the recording), so a late FPL
      // correction gives a fresh key rather than a stale answer.
      const out = event.finished
        ? await reviewCache(
            [gw, entryId, them.entryId, recLog.length, gws.length, liveMatches.map((x) => `${x.live1}-${x.live2}`).join(",")].join("|"),
            compute,
          )
        : await compute();
      review = out.review;
      timeline = out.timeline;
    }

    if (autoMode === "review") mark("review sims");
    let prep: PrepData | null = null;
    let runInView: RunIn | null = null;
    if (autoMode === "prep") {
      const [meBase, themBase, schedule] = await Promise.all([
        likelyBase(entryId, gw),
        likelyBase(theirs.id, gw),
        loadSchedule(leagueId, entryId).catch(() => null), // a nice-to-have: never fail the page over it
      ]);
      if (schedule) runInView = runIn(entryId, schedule, gw, recent, new Map(before.map((r) => [r.entryId, r.rank])));
      mark("prep");
      prep = {
        players: projPlayers,
        me: meBase,
        them: themBase,
        stakes: leagueStakes(before, entryId, theirs.id),
        windowGws: gws,
        minPlay: boot.minPlay,
      };
    }

    return {
      ...withLive,
      projectedFinal,
      timeline,
      stillToPlay,
      stillToPlayOther,
      whatIf,
      review,
      prep,
      runIn: runInView,
      matchup: {
        matchId: m.id,
        me,
        them,
        groups: me.team && them.team ? groupMatchup(me.team, them.team) : null,
      },
    };
  } catch (e) {
    if (e instanceof ParseError) console.error("[matchup] parse failure", e.message);
    if (e instanceof FplError) console.error("[matchup] fpl failure", e.status, e.path);
    throw fplViewError(e) ?? e;
  }
}

/** Last 5 finished H2H gameweeks before `gw`, per team (oldest first). Finished weeks are cached a day. */
/**
 * Each team's last five results before this gameweek, and the table as it stood before it. FPL only publishes
 * today's table, so for an older gameweek the table is rebuilt from the results of every week before it.
 */
async function loadHistory(
  leagueId: number, gw: number, startEvent: number, events: GameEvent[], rows: StandingRow[],
): Promise<{ form: FormRow[]; before: StandingRow[]; recent: Map<number, number[]> }> {
  const prior = events.filter((e) => e.finished && e.id < gw && e.id >= startEvent).map((e) => e.id);
  // FPL's table already stands before this gameweek unless a team has played more weeks than that.
  const rebuild = rows.some((r) => r.played > prior.length);
  const gws = rebuild ? prior : prior.slice(-RECENT_WEEKS);
  const weeks = await Promise.all(
    gws.map(async (k) => {
      const raw = await fplGet(`/leagues-h2h-matches/league/${leagueId}/?event=${k}`, TTL.picksFinished);
      return { gw: k, matches: raw ? parseMatches(raw).matches : [] };
    }),
  );
  const resultsOf = (entryId: number) => {
    const out: FormRow["results"] = [];
    for (const w of weeks) {
      const m = w.matches.find((x) => x.entry1.id === entryId || x.entry2.id === entryId);
      if (!m) continue;
      const [a, b] = m.entry1.id === entryId ? [m.entry1, m.entry2] : [m.entry2, m.entry1];
      out.push({ gw: w.gw, result: a.points > b.points ? "W" : a.points < b.points ? "L" : "D", pf: a.points, pa: b.points, opp: b.name });
    }
    return out;
  };
  const all = new Map(rows.map((r) => [r.entryId, resultsOf(r.entryId)]));
  const form = rows.map((r) => {
    const results = all.get(r.entryId)!.slice(-5);
    const avg = results.length ? Math.round(results.reduce((x, y) => x + y.pf, 0) / results.length) : 0;
    return { entryId: r.entryId, name: r.entryName, results, avg };
  });
  const recent = new Map(rows.map((r) => [r.entryId, all.get(r.entryId)!.slice(-RECENT_WEEKS).map((x) => x.pf)]));
  if (!rebuild) return { form, before: rows, recent };

  const count = (rs: FormRow["results"], x: "W" | "D" | "L") => rs.filter((y) => y.result === x).length;
  const rebuilt = rows.map((r) => {
    const rs = all.get(r.entryId)!;
    const won = count(rs, "W"), drawn = count(rs, "D"), lost = count(rs, "L");
    return {
      ...r, won, drawn, lost, played: rs.length,
      points: won * 3 + drawn, pointsFor: rs.reduce((x, y) => x + y.pf, 0),
    };
  });
  // FPL's order: league points, then points scored.
  const sorted = rebuilt.sort((a, b) => b.points - a.points || b.pointsFor - a.pointsFor);
  sorted.forEach((r, i) => {
    const p = sorted[i - 1];
    r.rank = p && p.points === r.points && p.pointsFor === r.pointsFor ? p.rank : i + 1;
    r.lastRank = r.rank;
  });
  return { form, before: sorted, recent };
}

function buildStillToPlay(
  me: ScoredTeam,
  them: ScoredTeam,
  meByKey: Record<string, number>,
  themByKey: Record<string, number>,
  fixtures: Fixture[],
  live: Map<number, LivePlayer>,
  boot: Bootstrap,
): StillToPlay[] {
  const clock = matchClock(live);
  const side = (t: ScoredTeam, byKey: Record<string, number>, f: Fixture): StillToPlaySide => ({
    players: t.picks
      .filter((p) => p.fixtures.some((x) => x.fixtureId === f.id))
      .sort((a, b) => Number(b.counts) - Number(a.counts) || a.slot - b.slot)
      .map((p) => ({ id: p.playerId, name: p.name, counts: p.counts, multiplier: p.multiplier })),
    expected: Math.round(((byKey[`${f.id}:${f.homeTeam}`] ?? 0) + (byKey[`${f.id}:${f.awayTeam}`] ?? 0)) * 10) / 10,
  });
  const out: StillToPlay[] = [];
  for (const f of fixtures) {
    const st = fixtureState(f);
    if (st === "done") continue;
    const m = side(me, meByKey, f);
    const t = side(them, themByKey, f);
    if (m.players.length === 0 && t.players.length === 0) continue;
    out.push({
      fixtureId: f.id,
      kickoff: f.kickoff,
      state: st,
      minute: clock.get(f.id) ?? f.minutes,
      home: boot.teams.get(f.homeTeam)?.shortName ?? "?",
      away: boot.teams.get(f.awayTeam)?.shortName ?? "?",
      homeScore: f.homeScore,
      awayScore: f.awayScore,
      me: m,
      them: t,
    });
  }
  // In progress first, then by kickoff; unscheduled (postponed) last.
  return out.sort(
    (a, b) =>
      Number(b.state === "playing") - Number(a.state === "playing") ||
      (a.kickoff ? Date.parse(a.kickoff) : Infinity) - (b.kickoff ? Date.parse(b.kickoff) : Infinity),
  );
}

/** Players with something left to play (not subbed off, game not over), from either side. */
function whatIfPlayers(me: ScoredTeam, them: ScoredTeam, teams: [SimTeam, SimTeam], fixtures: Fixture[], boot: Bootstrap): WhatIfPlayer[] {
  const fxById = new Map(fixtures.map((f) => [f.id, f]));
  const out = new Map<number, WhatIfPlayer>();
  ([[me, teams[0], "me"], [them, teams[1], "them"]] as const).forEach(([t, sim, side]) => {
    for (const p of t.picks) {
      if (p.state !== "notStarted" && p.state !== "playing") continue;
      const sp = sim.players.find((x) => x.id === p.playerId);
      const rem = sp?.remaining.find((x) => x.kind === "full" || x.status !== "subbedOff");
      if (!rem) continue;
      const mult = p.counts ? p.multiplier : 0;
      const prev = out.get(p.playerId);
      if (prev) {
        if (side === "me") prev.multMe = mult; else prev.multThem = mult;
        continue;
      }
      const [fid, tid] = rem.key.split(":").map(Number);
      const f = fxById.get(fid);
      if (!f) continue;
      const home = f.homeTeam === tid;
      const oppTeam = home ? f.awayTeam : f.homeTeam;
      const conceded = rem.kind === "partial" ? rem.concededNow : 0;
      out.set(p.playerId, {
        id: p.playerId,
        name: p.name,
        teamShort: p.teamShort,
        oppShort: boot.teams.get(oppTeam)?.shortName ?? "?",
        pos: p.position,
        multMe: side === "me" ? mult : null,
        multThem: side === "them" ? mult : null,
        ownKey: rem.key,
        oppKey: `${fid}:${oppTeam}`,
        csPossible: conceded === 0,
        playing: rem.kind === "partial",
      });
    }
  });
  return [...out.values()];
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

// ---- Background warming ----
// The simulations block this server while they run, so warming must never sit in front of a real visitor. One
// queue for the whole server, one page at a time, each only once nobody has made a request for a moment. Pages most
// likely to be opened next (the arrows' neighbouring weeks) go first; the rest of a finished week's league after.

type WarmJob = { key: string; leagueId: number; gw: number; entry: number; quietMs: number; prio: number };
const queue: WarmJob[] = [];
const known = new Set<string>(); // queued or done, so nothing is worked out twice
let worker: Promise<void> | null = null;
let seq = 0;
let lastVisit = 0;

/** Call at the start of every real page request. */
export function noteVisit() {
  lastVisit = Date.now();
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Queue pages to work out in the background. `next`: the most likely next clicks (short quiet wait, first in line);
 * otherwise the rest of a league (longer quiet wait). Returns the queue's worker, for after() to wait on.
 */
export function warmPages(leagueId: number, gw: number, entries: number[], next: boolean): Promise<void> {
  for (const entry of entries) {
    const key = `${leagueId}:${gw}:${entry}`;
    if (known.has(key)) continue;
    known.add(key);
    if (known.size > 2000) known.delete(known.values().next().value!);
    // "Next" pages: newest first, as the visitor has moved on from older ones. The rest: in order, after them.
    seq++;
    queue.push({ key, leagueId, gw, entry, quietMs: next ? 400 : 1500, prio: next ? -seq : 1e9 + seq });
  }
  queue.sort((x, y) => x.prio - y.prio);
  if (queue.length > 60) queue.splice(60).forEach((j) => known.delete(j.key));
  worker ??= (async () => {
    const deadline = Date.now() + 45_000; // within the page's maxDuration
    try {
      while (queue.length) {
        const job = queue[0];
        while (Date.now() - lastVisit < job.quietMs) {
          if (Date.now() > deadline) return;
          await sleep(100);
        }
        // The queue may have changed while waiting: take whatever is first now.
        const run = queue.shift()!;
        try {
          await loadMatchup(run.leagueId, run.gw, run.entry);
        } catch (e) {
          console.warn("[warm] failed", run.key, e);
        }
      }
    } finally {
      // Anything left goes back to "not known", so a later page can queue it again.
      for (const j of queue.splice(0)) known.delete(j.key);
      worker = null;
    }
  })();
  return worker;
}
