// Simple projection model (stopgap until the component model lands):
//   points per fixture = 50% last 5 finished gameweeks + 50% season so far,
//                        each as points / fixtures their team played
//   projected points   = points per fixture x fixtures this gameweek x chance of playing
// Pure module: runs on the server and in the browser (prep what-ifs).

import type { Position } from "./parse";

/** Sum of points and fixtures over the history window, per player. */
export type Histories = Record<number, { points: number; fixtures: number }>;

export function perFixture(h: Histories, playerId: number): number {
  const x = h[playerId];
  return x && x.fixtures > 0 ? x.points / x.fixtures : 0;
}

/**
 * Stopgap model: half recent form (last 5 finished gameweeks), half season.
 * Both are points per team fixture, so missed games count as 0.
 */
export function blendedPerFixture(recent: Histories, season: Histories, playerId: number): number {
  const r = recent[playerId];
  const s = season[playerId];
  if (!s || s.fixtures === 0) return perFixture(recent, playerId);
  if (!r || r.fixtures === 0) return perFixture(season, playerId);
  return 0.5 * perFixture(recent, playerId) + 0.5 * perFixture(season, playerId);
}

/** 0..1. FPL's chance of playing; injured/suspended/unavailable with no figure = 0. */
export function availability(status: string, chance: number | null): number {
  if (chance !== null) return Math.max(0, Math.min(1, chance / 100));
  return status === "i" || status === "s" || status === "u" || status === "n" ? 0 : 1;
}

/** Everything the prep view needs about one player, precomputed on the server. */
export interface PlayerProj {
  id: number;
  name: string;
  teamShort: string;
  position: Position;
  cost: number; // tenths of a million
  form: number;
  perFixture: number;
  fixtures: { opp: string; home: boolean; difficulty: number }[];
  availability: number;
  news: string;
  proj: number; // projected points this gameweek (1 decimal)
}

export interface BasePick {
  playerId: number;
  slot: number;
  isCaptain: boolean;
  isViceCaptain: boolean;
}

export interface ProjRow {
  player: PlayerProj;
  slot: number;
  counts: boolean;
  role: "starter" | "bench" | "subIn" | "subOut";
  isCaptain: boolean;
  isVice: boolean;
  multiplier: number;
  contribution: number;
  transferredIn: boolean;
}

export interface ProjTeam {
  rows: ProjRow[];
  total: number;
  captainId: number | null;
  notes: string[];
}

const round1 = (n: number) => Math.round(n * 10) / 10;
const certainOut = (p: PlayerProj) => p.fixtures.length === 0 || p.availability === 0;

/**
 * Likely XI with projections. Applies an optional transfer (same position,
 * same slot) and captain choice, then simple autosubs for players certain
 * not to play (no fixture or 0% chance), then captaincy (vice if captain out).
 */
export function projectTeam(
  base: BasePick[],
  players: Map<number, PlayerProj>,
  minPlay: Record<Position, number>,
  opts: { captainId?: number | null; transfer?: { out: number; in: number } | null; captainMult?: number } = {},
): ProjTeam {
  const notes: string[] = [];
  const picks = base.map((b) => ({ ...b }));
  let transferredIn: number | null = null;
  if (opts.transfer) {
    const t = picks.find((p) => p.playerId === opts.transfer!.out);
    if (t && players.has(opts.transfer.in) && !picks.some((p) => p.playerId === opts.transfer!.in)) {
      t.playerId = opts.transfer.in;
      transferredIn = opts.transfer.in;
      if (t.isCaptain || t.isViceCaptain) {
        notes.push("You transferred out your captain or vice captain; pick a new one.");
        t.isCaptain = false;
        t.isViceCaptain = false;
      }
    }
  }
  if (opts.captainId && picks.some((p) => p.playerId === opts.captainId)) {
    for (const p of picks) {
      if (p.playerId === opts.captainId) {
        if (p.isViceCaptain) {
          // Swap: old captain becomes vice.
          const old = picks.find((x) => x.isCaptain);
          if (old) old.isViceCaptain = true;
        }
        p.isCaptain = true;
        p.isViceCaptain = false;
      } else p.isCaptain = false;
    }
  }

  const rows: ProjRow[] = picks
    .filter((p) => players.has(p.playerId))
    .sort((a, b) => a.slot - b.slot)
    .map((p) => ({
      player: players.get(p.playerId)!,
      slot: p.slot,
      counts: p.slot <= 11,
      role: p.slot <= 11 ? "starter" : "bench",
      isCaptain: false,
      isVice: p.isViceCaptain,
      multiplier: 0,
      contribution: 0,
      transferredIn: p.playerId === transferredIn,
      _cap: p.isCaptain,
    }) as ProjRow & { _cap: boolean });

  const xi = rows.filter((r) => r.slot <= 11);
  const bench = rows.filter((r) => r.slot > 11);
  const used = new Set<number>();
  for (const s of xi) {
    if (!certainOut(s.player)) continue;
    for (const c of bench) {
      if (used.has(c.player.id) || certainOut(c.player)) continue;
      if ((s.player.position === 1) !== (c.player.position === 1)) continue;
      const counts: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0 };
      for (const r of rows) if (r.counts && r !== s) counts[r.player.position]++;
      counts[c.player.position]++;
      if (counts[1] !== 1 || !([2, 3, 4] as Position[]).every((p) => counts[p] >= minPlay[p])) continue;
      s.counts = false;
      s.role = "subOut";
      c.counts = true;
      c.role = "subIn";
      used.add(c.player.id);
      notes.push(`${s.player.name} is not expected to play; ${c.player.name} likely comes off the bench.`);
      break;
    }
  }

  const cap = rows.find((r) => (r as ProjRow & { _cap: boolean })._cap);
  const vice = rows.find((r) => r.isVice);
  let scoring = cap;
  if (cap && certainOut(cap.player)) {
    scoring = vice && !certainOut(vice.player) && vice.counts ? vice : undefined;
    notes.push(`Captain ${cap.player.name} is not expected to play${scoring ? `; armband goes to ${scoring.player.name}` : ""}.`);
  }
  const mult = opts.captainMult ?? 2;
  for (const r of rows) {
    delete (r as Partial<ProjRow & { _cap: boolean }>)._cap;
    r.isCaptain = r === scoring;
    r.multiplier = r.counts ? (r.isCaptain ? mult : 1) : 0;
    r.contribution = round1(r.player.proj * r.multiplier);
  }
  return {
    rows,
    total: round1(rows.reduce((s, r) => s + r.player.proj * r.multiplier, 0)),
    captainId: scoring?.player.id ?? null,
    notes,
  };
}

/**
 * Live: points still expected from a player. Unplayed fixtures count in full,
 * a fixture in progress counts for the share of 90 minutes left.
 */
export const UNUSED_SUB_FACTOR = 0.15;

export function remainingProjection(
  perFix: number,
  avail: number,
  fixtures: { state: "notStarted" | "playing" | "done"; minutes: number }[],
  playerMinutes = 0,
): number {
  let left = 0;
  for (const f of fixtures) {
    if (f.state === "notStarted") left += 1;
    else if (f.state === "playing") {
      const share = Math.max(0, 90 - f.minutes) / 90;
      // On the pitch or subbed in: full share. 0 minutes in a game underway: probably an unused sub.
      // (A double gameweek mixes both fixtures' minutes; good enough for v1.)
      left += playerMinutes > 0 ? share : share * UNUSED_SUB_FACTOR;
    }
  }
  return perFix * avail * left;
}
