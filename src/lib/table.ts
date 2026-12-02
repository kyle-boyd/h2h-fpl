import type { GameEvent, H2HMatch, StandingRow } from "./fpl/parse";

export type Mode = "prep" | "live" | "review";

export interface LiveMatch extends H2HMatch {
  /** True score (live, after autosubs/hits), falls back to FPL's saved score. */
  live1: number;
  live2: number;
  /** Players with points still to come (not started or playing). */
  toPlay1: number;
  toPlay2: number;
  /** At least one counting player on either side has played or is playing. */
  underway: boolean;
}

export interface TableRow extends StandingRow {
  liveRank: number;
  /** Result this gameweek added on top of FPL's table, if any. */
  liveResult: "W" | "D" | "L" | null;
  livePoints: number;
  livePointsFor: number;
}

/**
 * FPL's H2H table only includes a gameweek once it is finished. While it is
 * live (or just finished but not yet counted), add the live result on top.
 * A team's row already includes this gameweek if it has played (gw - start + 1) matches.
 */
export function liveTable(rows: StandingRow[], matches: LiveMatch[], gw: number, startEvent: number, mode: Mode) {
  const before = gw - startEvent; // matches played before this gameweek
  let tableIsLive = false;
  const table: TableRow[] = rows.map((r) => {
    const base: TableRow = { ...r, liveRank: r.rank, liveResult: null, livePoints: r.points, livePointsFor: r.pointsFor };
    if (mode === "prep" || r.played !== before) return base;
    const m = matches.find((x) => x.entry1.id === r.entryId || x.entry2.id === r.entryId);
    // Don't hand out a 0-0 "draw" before anyone in the match has kicked a ball.
    if (!m || (mode === "live" && !m.underway)) return base;
    const [mine, theirs] = m.entry1.id === r.entryId ? [m.live1, m.live2] : [m.live2, m.live1];
    const res = mine > theirs ? "W" : mine < theirs ? "L" : "D";
    tableIsLive = true;
    return {
      ...base,
      liveResult: res,
      livePoints: r.points + (res === "W" ? 3 : res === "D" ? 1 : 0),
      livePointsFor: r.pointsFor + mine,
    };
  });
  // FPL H2H tiebreak: league points, then total points scored.
  const sorted = [...table].sort((a, b) => b.livePoints - a.livePoints || b.livePointsFor - a.livePointsFor);
  sorted.forEach((r, i) => {
    r.liveRank = i > 0 && r.livePoints === sorted[i - 1].livePoints && r.livePointsFor === sorted[i - 1].livePointsFor
      ? sorted[i - 1].liveRank
      : i + 1;
  });
  return { table: sorted, tableIsLive };
}

export function modeFor(ev: GameEvent, now = Date.now()): Mode {
  if (now < Date.parse(ev.deadline)) return "prep";
  if (ev.finished) return "review";
  return "live";
}


export interface Stake {
  result: "W" | "D" | "L";
  points: number;
  bestRank: number; // if every other match goes your way
  worstRank: number; // if every other match goes against you
}

/** What a win, draw or loss does to your league position, given everyone else's possible results. */
export function leagueStakes(rows: StandingRow[], me: number, them: number): Stake[] {
  const mine = rows.find((r) => r.entryId === me);
  if (!mine) return [];
  const others = rows.filter((r) => r.entryId !== me);
  return (["W", "D", "L"] as const).map((result) => {
    const points = mine.points + (result === "W" ? 3 : result === "D" ? 1 : 0);
    const oppGain = result === "W" ? 0 : result === "D" ? 1 : 3;
    const gainBest = (r: StandingRow) => (r.entryId === them ? oppGain : 0);
    const gainWorst = (r: StandingRow) => (r.entryId === them ? oppGain : 3);
    // Ties go to points scored, which is unknown in advance: best case wins ties, worst case loses them.
    const bestRank = 1 + others.filter((r) => r.points + gainBest(r) > points).length;
    const worstRank = 1 + others.filter((r) => r.points + gainWorst(r) >= points).length;
    return { result, points, bestRank, worstRank };
  });
}
