import type { Bootstrap, Fixture, LivePlayer } from "./fpl/parse";
import type { PlayerProj } from "./fpl/project";
import { fixtureState, type ScoredTeam } from "./fpl/score";
import { simulateTeams, winChance, type SimTeam } from "./fpl/sim";

/** One step of the win-chance timeline: the state after a kickoff slot has finished. */
export interface TimelinePoint {
  /** "Deadline", or the slot's kickoff time (ISO) for the client to format. */
  kickoff: string | null;
  /** Chance you win (draws count half), with the matches up to here played and the rest simulated. */
  win: number;
  /** Matches in this slot, e.g. "ARS v CHE". */
  matches: string[];
  /** Players who moved the gap most in this slot (you minus them, after captaincy), biggest first. */
  movers: Mover[];
  /**
   * When several of the slot's matches involve either team: each match's fair share of the slot's swing
   * (Shapley value: its effect averaged over every order the matches could have finished in). Shares add up
   * exactly to the slot's change in win chance. Smallest first.
   */
  games?: { match: string; share: number; movers: Mover[] }[];
}

export interface Mover {
  name: string;
  side: "me" | "them";
  points: number;
}

export interface Timeline {
  points: TimelinePoint[];
  /** Live: slots still to finish (none for a finished gameweek). */
  slotsLeft: number;
}

type ProvBonus = Map<number, Map<number, number>>;

/** Picks in the order they stood at the deadline (FPL moves autosubs into the XI once a week is finished). */
function deadlineOrder(team: ScoredTeam) {
  const slot = new Map(team.picks.map((p) => [p.playerId, p.slot]));
  for (const s of team.autoSubs) {
    const a = slot.get(s.in), b = slot.get(s.out);
    if (a !== undefined && b !== undefined && a < b) {
      slot.set(s.in, b);
      slot.set(s.out, a);
    }
  }
  return [...team.picks].sort((x, y) => slot.get(x.playerId)! - slot.get(y.playerId)!);
}

/** A player's points from the given fixtures (bonus included, provisional if FPL has not confirmed it). */
function pointsIn(id: number, fxIds: Set<number>, live: Map<number, LivePlayer>, prov: ProvBonus): { pts: number; mins: number } {
  let pts = 0, mins = 0;
  for (const x of live.get(id)?.explain ?? []) {
    if (!fxIds.has(x.fixtureId)) continue;
    for (const s of x.stats) {
      pts += s.points;
      if (s.identifier === "minutes") mins += s.value;
    }
  }
  for (const [fid, v] of prov.get(id) ?? []) if (fxIds.has(fid)) pts += v;
  return { pts, mins };
}

/** The team as a simulation input with the given fixtures already played and every other fixture still to come. */
function teamAt(team: ScoredTeam, done: Set<number>, projById: Map<number, PlayerProj>, live: Map<number, LivePlayer>, prov: ProvBonus, boot: Bootstrap): SimTeam {
  return {
    players: deadlineOrder(team).map((p) => {
      const { pts, mins } = pointsIn(p.playerId, done, live, prov);
      return {
        id: p.playerId,
        pos: p.position,
        current: pts,
        playedAlready: mins > 0,
        remaining: (projById.get(p.playerId)?.outlooks ?? [])
          .filter((ol) => !done.has(ol.fixtureId))
          .map((ol) => ({ kind: "full" as const, key: ol.key, o: ol.o })),
      };
    }),
    captainId: team.picks.find((p) => p.pickedCaptain)?.playerId ?? null,
    viceId: team.picks.find((p) => p.pickedVice)?.playerId ?? null,
    captainMult: team.chip === "3xc" ? 3 : 2,
    benchBoost: team.chip === "bboost",
    hits: team.transferCost,
    minPlay: boot.minPlay,
  };
}

/**
 * Win chance through the gameweek, one step per kickoff slot that involves either team.
 * FPL gives points per match but not when in the match they came, so this cannot step at each goal.
 * Each step re-runs the simulation with the finished matches fixed and the rest simulated from the model.
 */
export function buildTimeline(args: {
  me: ScoredTeam;
  them: ScoredTeam;
  fixtures: Fixture[];
  live: Map<number, LivePlayer>;
  prov: ProvBonus;
  projById: Map<number, PlayerProj>;
  boot: Bootstrap;
  runs: number;
  seed: number;
}): Timeline {
  const { me, them, fixtures, live, prov, projById, boot, runs, seed } = args;
  const teamIds = new Set(
    [...me.picks, ...them.picks].map((p) => boot.players.get(p.playerId)?.teamId).filter((x): x is number => x !== undefined),
  );
  const slots = new Map<string, Fixture[]>();
  for (const f of [...fixtures].sort((a, b) => (a.kickoff ?? "").localeCompare(b.kickoff ?? ""))) {
    if (!f.kickoff) continue; // postponed
    if (!teamIds.has(f.homeTeam) && !teamIds.has(f.awayTeam)) continue; // nobody from either team plays
    slots.set(f.kickoff, [...(slots.get(f.kickoff) ?? []), f]);
  }

  // Final multiplier of each player (after autosubs and captaincy), for crediting the slot's points.
  const mult = (t: ScoredTeam) => new Map(t.picks.map((p) => [p.playerId, p.multiplier]));
  const mm = mult(me), tm = mult(them);
  const names = new Map([...me.picks, ...them.picks].map((p) => [p.playerId, p.name]));

  const short = (t: number) => boot.teams.get(t)?.shortName ?? "?";
  const label = (f: Fixture) => `${short(f.homeTeam)} v ${short(f.awayTeam)}`;
  const moversIn = (ids: Set<number>, top: number): Mover[] => {
    const net = new Map<number, number>();
    for (const id of new Set([...mm.keys(), ...tm.keys()])) {
      const { pts } = pointsIn(id, ids, live, prov);
      const n = pts * (mm.get(id) ?? 0) - pts * (tm.get(id) ?? 0);
      if (n !== 0) net.set(id, n);
    }
    return [...net]
      .sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))
      .slice(0, top)
      .map(([id, n]) => ({ name: names.get(id) ?? `Player ${id}`, side: n > 0 ? ("me" as const) : ("them" as const), points: Math.abs(n) }));
  };

  const sim = (done: Set<number>) => {
    const [a, b] = simulateTeams([teamAt(me, done, projById, live, prov, boot), teamAt(them, done, projById, live, prov, boot)], runs, seed);
    return winChance(a, b);
  };

  const done = new Set<number>();
  const points: TimelinePoint[] = [{ kickoff: null, win: sim(done), matches: [], movers: [] }];
  let slotsLeft = 0;
  for (const [kickoff, fx] of slots) {
    if (!fx.every((f) => fixtureState(f) === "done")) {
      slotsLeft++;
      continue;
    }
    const before = new Set(done);
    const prevWin = points[points.length - 1].win;
    fx.forEach((f) => done.add(f.id));
    const win = sim(done);
    let games: TimelinePoint["games"];
    if (fx.length > 1) {
      // Exact Shapley values over the 2^k subsets of this slot's matches (k is at most about 6).
      const k = fx.length;
      const v = new Array<number>(1 << k);
      v[0] = prevWin;
      v[(1 << k) - 1] = win;
      for (let mask = 1; mask < (1 << k) - 1; mask++) {
        const d = new Set(before);
        fx.forEach((f, j) => { if (mask & (1 << j)) d.add(f.id); });
        v[mask] = sim(d);
      }
      const fact = (x: number): number => (x <= 1 ? 1 : x * fact(x - 1));
      const bits = (x: number) => x.toString(2).replace(/0/g, "").length;
      games = fx.map((f, j) => {
        let share = 0;
        for (let mask = 0; mask < 1 << k; mask++) {
          if (mask & (1 << j)) continue;
          const sz = bits(mask);
          share += ((fact(sz) * fact(k - sz - 1)) / fact(k)) * (v[mask | (1 << j)] - v[mask]);
        }
        return { match: label(f), share, movers: moversIn(new Set([f.id]), 2) };
      }).sort((a, b) => Math.abs(a.share) - Math.abs(b.share));
    }
    points.push({ kickoff, win, matches: fx.map(label), movers: moversIn(new Set(fx.map((f) => f.id)), 2), games });
  }
  return { points, slotsLeft };
}
