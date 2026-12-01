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

