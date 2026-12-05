import "server-only";
import type { VoiceData } from "./voice";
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
  type EntryPicks,
  type Fixture,
  type LivePlayer,
  type GameEvent,
  type StandingRow,
} from "./fpl/parse";
import { provisionalBonus } from "./fpl/bonus";
import { type BasePick, type PlayerProj } from "./fpl/project";
import { marginStats, simulateTeams, winChance, type SimTeam } from "./fpl/sim";
import { buildTimeline, type Timeline } from "./timeline";
import { loadRecording } from "./recorder";
import { kickoffSimTeam, liveSimTeam, loadModel, matchClock, playerProjections } from "./projections";
import { allPlay } from "./review";
import { leagueStakes, liveTable, modeFor, type Stake, type LiveMatch, type TableRow } from "./table";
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
  meMissing: "noEntry" | "notInLeague" | null;
  notes: string[];
  fetchedAt: string;
}

export class ViewError extends Error {}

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

export async function loadBootstrap(): Promise<Bootstrap> {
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
    const form = await loadForm(leagueId, gw, standings.startEvent, boot.events, standings.rows);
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
    const projPlayers = model ? playerProjections(boot, model, fixtures, autoMode) : [];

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
    let timeline: MatchupView["timeline"] = null;
    const recLog = autoMode !== "prep" && entryId !== null ? await loadRecording(gw) : [];
    const recorded =
      recLog.length && parsedPicks.has(entryId!) && parsedPicks.has(them.entryId)
        ? { log: recLog, me: parsedPicks.get(entryId!)!, them: parsedPicks.get(them.entryId)! }
        : null;
    let whatIf: WhatIfData | null = null;
    let stillToPlay: StillToPlay[] | null = null;
    let stillToPlayOther: MatchupView["stillToPlayOther"] = null;
    if (autoMode === "live" && me.team && them.team && liveData) {
      const byId = new Map(projPlayers.map((p) => [p.id, p]));
      const teams: [SimTeam, SimTeam] = [
        liveSimTeam(me.team, byId, fixtures, liveData, boot),
        liveSimTeam(them.team, byId, fixtures, liveData, boot),
      ];
      const RUNS = 4000;
      const [a, b] = simulateTeams(teams, RUNS, gw);
      const sum = (x: { mean: number; p10: number; p90: number }) => ({
        mean: Math.round(x.mean),
        p10: Math.round(x.p10),
        p90: Math.round(x.p90),
      });
      projectedFinal = { me: sum(a), them: sum(b), margin: sum(marginStats(a, b)), winChance: Math.round(winChance(a, b) * 100) / 100 };
      whatIf = { teams, players: whatIfPlayers(me.team, them.team, teams, fixtures, boot), runs: RUNS, seed: gw };
      stillToPlay = buildStillToPlay(me.team, them.team, a.byKey, b.byKey, fixtures, liveData, boot);
      const keySum = (x: Record<string, number>) => Object.values(x).reduce((s, v) => s + v, 0);
      const r1 = (x: number) => Math.round(x * 10) / 10;
      stillToPlayOther = {
        me: r1(a.mean - me.team.netPoints - keySum(a.byKey)),
        them: r1(b.mean - them.team.netPoints - keySum(b.byKey)),
      };
      const tl = buildTimeline({ me: me.team, them: them.team, fixtures, live: liveData, prov: provData, projById: byId, boot, runs: RUNS, seed: gw, recorded });
      timeline = { ...tl, now: tl.slotsLeft > 0 ? projectedFinal.winChance : null };
    }

    let review: MatchupView["review"] = null;
    if (autoMode === "review" && me.team && them.team) {
      const byId = new Map(projPlayers.map((p) => [p.id, p]));
      const [a, b] = simulateTeams([kickoffSimTeam(me.team, byId, boot), kickoffSimTeam(them.team, byId, boot)], 4000, gw);
      const sum = (x: { mean: number; p10: number; p90: number }) => ({ mean: Math.round(x.mean), p10: Math.round(x.p10), p90: Math.round(x.p90) });
      const expected: Record<number, number> = {};
      if (gws.length) for (const p of [...me.team.picks, ...them.team.picks]) expected[p.playerId] = byId.get(p.playerId)?.proj ?? 0;
      const others = liveMatches.flatMap((x) => [
        x.entry1.id !== entryId && x.entry1.id !== null ? x.live1 : null,
        x.entry2.id !== entryId && x.entry2.id !== null ? x.live2 : null,
      ]).filter((x): x is number => x !== null);
      if (gws.length && liveData)
        timeline = { ...buildTimeline({ me: me.team, them: them.team, fixtures, live: liveData, prov: provData, projById: byId, boot, runs: 4000, seed: gw, recorded }), now: null };
      review = {
        kickoff: gws.length ? { me: sum(a), them: sum(b), margin: sum(marginStats(a, b)), winChance: Math.round(winChance(a, b) * 100) / 100 } : null,
        allPlay: allPlay(me.team.netPoints, others),
        expected,
        basedOnGws: gws.length,
      };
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
      timeline,
      stillToPlay,
      stillToPlayOther,
      whatIf,
      review,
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

/** Last 5 finished H2H gameweeks before `gw`, per team (oldest first). Finished weeks are cached a day. */
async function loadForm(leagueId: number, gw: number, startEvent: number, events: GameEvent[], rows: StandingRow[]): Promise<FormRow[]> {
  const gws = events.filter((e) => e.finished && e.id < gw && e.id >= startEvent).map((e) => e.id).slice(-5);
  const weeks = await Promise.all(
    gws.map(async (k) => {
      const raw = await fplGet(`/leagues-h2h-matches/league/${leagueId}/?event=${k}`, TTL.picksFinished);
      return { gw: k, matches: raw ? parseMatches(raw).matches : [] };
    }),
  );
  return rows.map((r) => {
    const results: FormRow["results"] = [];
    for (const w of weeks) {
      const m = w.matches.find((x) => x.entry1.id === r.entryId || x.entry2.id === r.entryId);
      if (!m) continue;
      const [a, b] = m.entry1.id === r.entryId ? [m.entry1, m.entry2] : [m.entry2, m.entry1];
      results.push({ gw: w.gw, result: a.points > b.points ? "W" : a.points < b.points ? "L" : "D", pf: a.points, pa: b.points, opp: b.name });
    }
    const avg = results.length ? Math.round(results.reduce((x, y) => x + y.pf, 0) / results.length) : 0;
    return { entryId: r.entryId, name: r.entryName, results, avg };
  });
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
