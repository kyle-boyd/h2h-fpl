// Prep-side team helpers: likely XI, transfer/captain what-ifs, simple autosubs.
// Player projections come from the component model (model.ts); ranges and win
// chance from the simulation (sim.ts). Pure module: server and browser.

import type { FixtureOutlook } from "./model";
import type { Position } from "./parse";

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
  fixtures: { opp: string; home: boolean; difficulty: number }[];
  availability: number;
  news: string;
  proj: number; // projected points this gameweek (1 decimal)
  /** Model outlook per fixture this gameweek, for simulation. key = fixtureId:teamId. */
  outlooks: { fixtureId: number; key: string; o: FixtureOutlook }[];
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
  /** Captain and vice as picked (before any armband hand-over), for simulation. */
  pickedCaptainId: number | null;
  viceId: number | null;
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
    pickedCaptainId: cap?.player.id ?? null,
    viceId: vice?.player.id ?? null,
    notes,
  };
}

/** Simulation input for a projected (prep) team. Slots in order; sim applies autosubs itself. */
export function simTeamFromProj(t: ProjTeam, minPlay: Record<Position, number>, hits = 0): import("./sim").SimTeam {
  return {
    players: [...t.rows]
      .sort((a, b) => a.slot - b.slot)
      .map((r) => ({
        id: r.player.id,
        pos: r.player.position,
        current: 0,
        playedAlready: false,
        remaining: r.player.outlooks.map((x) => ({ kind: "full" as const, key: x.key, o: x.o })),
      })),
    captainId: t.pickedCaptainId,
    viceId: t.viceId,
    captainMult: 2,
    benchBoost: false,
    hits,
    minPlay,
  };
}
