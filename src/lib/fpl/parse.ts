// Defensive parsers. The FPL API is undocumented and changes shape between
// seasons, so every field is read through a guard. Required fields that are
// missing throw a ParseError naming the field; optional ones fall back.

export class ParseError extends Error {}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);

function obj(v: unknown, where: string): Obj {
  if (!isObj(v)) throw new ParseError(`Expected object at ${where}`);
  return v;
}
function arr(v: unknown, where: string): unknown[] {
  if (!Array.isArray(v)) throw new ParseError(`Expected list at ${where}`);
  return v;
}
function num(o: Obj, k: string, where: string): number {
  const v = o[k];
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v))) return Number(v);
  throw new ParseError(`Missing number ${where}.${k}`);
}
function optNum(o: Obj, k: string, fallback: number | null = null): number | null {
  const v = o[k];
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v))) return Number(v);
  return fallback;
}
function str(o: Obj, k: string, where: string): string {
  const v = o[k];
  if (typeof v === "string") return v;
  throw new ParseError(`Missing text ${where}.${k}`);
}
const optStr = (o: Obj, k: string, fb = ""): string => (typeof o[k] === "string" ? (o[k] as string) : fb);
const bool = (o: Obj, k: string): boolean => o[k] === true;

/** Parse each row; drop (and log) rows that fail rather than failing the whole page. */
function rows<T>(list: unknown[], where: string, fn: (o: Obj, w: string) => T): T[] {
  const out: T[] = [];
  list.forEach((r, i) => {
    try {
      out.push(fn(obj(r, `${where}[${i}]`), `${where}[${i}]`));
    } catch (e) {
      console.warn(`[fpl-parse] skipped ${where}[${i}]: ${(e as Error).message}`);
    }
  });
  return out;
}

// ---------- bootstrap-static ----------

export type Position = 1 | 2 | 3 | 4; // GKP DEF MID FWD
export interface Player {
  id: number;
  webName: string;
  teamId: number;
  position: Position;
  form: number;
  pointsPerGame: number;
  status: string; // a = available, d = doubtful, i = injured, s = suspended, u = unavailable
  chanceThisRound: number | null;
  chanceNextRound: number | null;
  news: string;
  selectedByPercent: number;
  nowCost: number;
}
export interface Team {
  id: number;
  name: string;
  shortName: string;
}
export interface GameEvent {
  id: number;
  name: string;
  deadline: string;
  finished: boolean;
  dataChecked: boolean;
  isCurrent: boolean;
  isNext: boolean;
  isPrevious: boolean;
}
export interface Bootstrap {
  players: Map<number, Player>;
  teams: Map<number, Team>;
  events: GameEvent[];
  /** Minimum starters per position, from element_types.squad_min_play. */
  minPlay: Record<Position, number>;
}

export function parseBootstrap(raw: unknown): Bootstrap {
  const o = obj(raw, "bootstrap");
  const players = rows(arr(o.elements, "elements"), "elements", (e, w) => ({
    id: num(e, "id", w),
    webName: str(e, "web_name", w),
    teamId: num(e, "team", w),
    position: num(e, "element_type", w) as Position,
    form: optNum(e, "form", 0)!,
    pointsPerGame: optNum(e, "points_per_game", 0)!,
    status: optStr(e, "status", "a"),
    chanceThisRound: optNum(e, "chance_of_playing_this_round"),
    chanceNextRound: optNum(e, "chance_of_playing_next_round"),
    news: optStr(e, "news"),
    selectedByPercent: optNum(e, "selected_by_percent", 0)!,
    nowCost: optNum(e, "now_cost", 0)!,
  }));
  const teams = rows(arr(o.teams, "teams"), "teams", (t, w) => ({
    id: num(t, "id", w),
    name: str(t, "name", w),
    shortName: str(t, "short_name", w),
  }));
  const events = rows(arr(o.events, "events"), "events", (e, w) => ({
    id: num(e, "id", w),
    name: optStr(e, "name", `Gameweek ${e.id}`),
    deadline: str(e, "deadline_time", w),
    finished: bool(e, "finished"),
    dataChecked: bool(e, "data_checked"),
    isCurrent: bool(e, "is_current"),
    isNext: bool(e, "is_next"),
    isPrevious: bool(e, "is_previous"),
  }));
  const minPlay: Record<Position, number> = { 1: 1, 2: 3, 3: 2, 4: 1 };
  if (Array.isArray(o.element_types)) {
    for (const t of o.element_types) {
      if (isObj(t)) {
        const id = optNum(t, "id");
        const min = optNum(t, "squad_min_play");
        if (id && id >= 1 && id <= 4 && min !== null) minPlay[id as Position] = min;
      }
    }
  }
  if (players.length === 0 || teams.length === 0 || events.length === 0) {
    throw new ParseError("Player, team or gameweek list came back empty");
  }
  return {
    players: new Map(players.map((p) => [p.id, p])),
    teams: new Map(teams.map((t) => [t.id, t])),
    events,
    minPlay,
  };
}

// ---------- fixtures ----------

export interface Fixture {
  id: number;
  event: number | null; // null = postponed / unscheduled
  kickoff: string | null;
  started: boolean;
  finished: boolean; // bonus confirmed
  finishedProvisional: boolean; // final whistle, bonus may still be provisional
  minutes: number;
  homeTeam: number;
  awayTeam: number;
  homeScore: number | null;
  awayScore: number | null;
  homeDifficulty: number;
  awayDifficulty: number;
  /** Per-player BPS in this fixture (both teams). */
  bps: { playerId: number; value: number }[];
  /** Bonus FPL has awarded in this fixture (empty until confirmed). */
  bonus: { playerId: number; value: number }[];
}

function fixtureStat(f: Obj, identifier: string): { playerId: number; value: number }[] {
  if (!Array.isArray(f.stats)) return [];
  const st = f.stats.find((x) => isObj(x) && x.identifier === identifier);
  if (!isObj(st)) return [];
  const out: { playerId: number; value: number }[] = [];
  for (const side of ["h", "a"]) {
    const list = st[side];
    if (!Array.isArray(list)) continue;
    for (const r of list) {
      if (!isObj(r)) continue;
      const playerId = optNum(r, "element");
      const value = optNum(r, "value");
      if (playerId !== null && value !== null) out.push({ playerId, value });
    }
  }
  return out;
}

export function parseFixtures(raw: unknown): Fixture[] {
  return rows(arr(raw, "fixtures"), "fixtures", (f, w) => ({
    id: num(f, "id", w),
    event: optNum(f, "event"),
    kickoff: typeof f.kickoff_time === "string" ? f.kickoff_time : null,
    started: bool(f, "started"),
    finished: bool(f, "finished"),
    finishedProvisional: bool(f, "finished_provisional"),
    minutes: optNum(f, "minutes", 0)!,
    homeTeam: num(f, "team_h", w),
    awayTeam: num(f, "team_a", w),
    homeScore: optNum(f, "team_h_score"),
    awayScore: optNum(f, "team_a_score"),
    homeDifficulty: optNum(f, "team_h_difficulty", 3)!,
    awayDifficulty: optNum(f, "team_a_difficulty", 3)!,
    bps: fixtureStat(f, "bps"),
    bonus: fixtureStat(f, "bonus"),
  }));
}

// ---------- event live ----------

export interface ExplainStat {
  identifier: string;
  points: number;
  value: number;
}
export interface LivePlayer {
  id: number;
  minutes: number;
  totalPoints: number;
  bonus: number;
  bps: number;
  starts: number;
  goals: number;
  assists: number;
  xg: number;
  xa: number;
  saves: number;
  yellow: number;
  red: number;
  /** Defensive contribution actions (count, not points). */
  dcCount: number;
  explain: { fixtureId: number; stats: ExplainStat[] }[];
}

export function parseLive(raw: unknown): Map<number, LivePlayer> {
  const o = obj(raw, "live");
  const list = rows(arr(o.elements, "live.elements"), "live.elements", (e, w) => {
    const s = obj(e.stats, `${w}.stats`);
    const explain = Array.isArray(e.explain)
      ? rows(e.explain, `${w}.explain`, (x, xw) => ({
          fixtureId: num(x, "fixture", xw),
          stats: rows(arr(x.stats, `${xw}.stats`), `${xw}.stats`, (st, sw) => ({
            identifier: str(st, "identifier", sw),
            points: optNum(st, "points", 0)!,
            value: optNum(st, "value", 0)!,
          })),
        }))
      : [];
    return {
      id: num(e, "id", w),
      minutes: optNum(s, "minutes", 0)!,
      totalPoints: num(s, "total_points", `${w}.stats`),
      bonus: optNum(s, "bonus", 0)!,
      bps: optNum(s, "bps", 0)!,
      starts: optNum(s, "starts", 0)!,
      goals: optNum(s, "goals_scored", 0)!,
      assists: optNum(s, "assists", 0)!,
      xg: optNum(s, "expected_goals", 0)!,
      xa: optNum(s, "expected_assists", 0)!,
      saves: optNum(s, "saves", 0)!,
      yellow: optNum(s, "yellow_cards", 0)!,
      red: optNum(s, "red_cards", 0)!,
      dcCount: optNum(s, "defensive_contribution", 0)!,
      explain,
    };
  });
  return new Map(list.map((p) => [p.id, p]));
}

// ---------- entry picks ----------

export type Chip = "bboost" | "3xc" | "freehit" | "wildcard" | string;
export interface Pick {
  playerId: number;
  slot: number; // 1-11 starting, 12-15 bench in order
  multiplier: number;
  isCaptain: boolean;
  isViceCaptain: boolean;
}
export interface EntryPicks {
  activeChip: Chip | null;
  picks: Pick[];
  officialAutoSubs: { in: number; out: number }[];
  /** Official points for the gameweek, before hits are taken off. */
  officialPoints: number | null;
  transferCost: number;
  bank: number | null;
  pointsOnBench: number | null;
}

export function parsePicks(raw: unknown): EntryPicks {
  const o = obj(raw, "picks");
  const picks = rows(arr(o.picks, "picks.picks"), "picks.picks", (p, w) => ({
    playerId: num(p, "element", w),
    slot: num(p, "position", w),
    multiplier: optNum(p, "multiplier", 1)!,
    isCaptain: bool(p, "is_captain"),
    isViceCaptain: bool(p, "is_vice_captain"),
  })).sort((a, b) => a.slot - b.slot);
  if (picks.length < 11) throw new ParseError(`Only ${picks.length} picks returned`);
  const h = isObj(o.entry_history) ? o.entry_history : {};
  const subs = Array.isArray(o.automatic_subs)
    ? rows(o.automatic_subs, "automatic_subs", (s, w) => ({
        in: num(s, "element_in", w),
        out: num(s, "element_out", w),
      }))
    : [];
  return {
    activeChip: typeof o.active_chip === "string" ? o.active_chip : null,
    picks,
    officialAutoSubs: subs,
    officialPoints: optNum(h, "points"),
    transferCost: optNum(h, "event_transfers_cost", 0)!,
    bank: optNum(h, "bank"),
    pointsOnBench: optNum(h, "points_on_bench"),
  };
}

// ---------- H2H league ----------

export interface StandingRow {
  entryId: number;
  entryName: string;
  playerName: string;
  rank: number;
  lastRank: number;
  points: number;
  won: number;
  drawn: number;
  lost: number;
  played: number;
  pointsFor: number;
}
export interface H2HStandings {
  leagueId: number;
  leagueName: string;
  startEvent: number;
  rows: StandingRow[];
  hasNext: boolean;
}

export function parseStandings(raw: unknown): H2HStandings {
  const o = obj(raw, "standings");
  const league = obj(o.league, "standings.league");
  const st = obj(o.standings, "standings.standings");
  return {
    leagueId: num(league, "id", "league"),
    leagueName: str(league, "name", "league"),
    startEvent: optNum(league, "start_event", 1)!,
    hasNext: bool(st, "has_next"),
    rows: rows(arr(st.results, "standings.results"), "standings.results", (r, w) => ({
      entryId: num(r, "entry", w),
      entryName: str(r, "entry_name", w),
      playerName: optStr(r, "player_name"),
      rank: num(r, "rank", w),
      lastRank: optNum(r, "last_rank", 0)!,
      points: num(r, "total", w),
      won: optNum(r, "matches_won", 0)!,
      drawn: optNum(r, "matches_drawn", 0)!,
      lost: optNum(r, "matches_lost", 0)!,
      played: optNum(r, "matches_played", 0)!,
      pointsFor: optNum(r, "points_for", 0)!,
    })),
  };
}

export interface H2HMatch {
  id: number;
  event: number;
  entry1: { id: number | null; name: string; player: string; points: number };
  entry2: { id: number | null; name: string; player: string; points: number };
  /** Which side won according to FPL; null if not decided / draw. */
  winner: number | null;
  isBye: boolean;
}

export function parseMatches(raw: unknown): { matches: H2HMatch[]; hasNext: boolean } {
  const o = obj(raw, "matches");
  return {
    hasNext: bool(o, "has_next"),
    matches: rows(arr(o.results, "matches.results"), "matches.results", (m, w) => ({
      id: num(m, "id", w),
      event: num(m, "event", w),
      entry1: {
        id: optNum(m, "entry_1_entry"),
        name: optStr(m, "entry_1_name", "Average"),
        player: optStr(m, "entry_1_player_name"),
        points: optNum(m, "entry_1_points", 0)!,
      },
      entry2: {
        id: optNum(m, "entry_2_entry"),
        name: optStr(m, "entry_2_name", "Average"),
        player: optStr(m, "entry_2_player_name"),
        points: optNum(m, "entry_2_points", 0)!,
      },
      winner: optNum(m, "winner"),
      isBye: bool(m, "is_bye"),
    })),
  };
}
