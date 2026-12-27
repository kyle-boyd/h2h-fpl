import { provisionalBonus } from "./fpl/bonus";
import type { Bootstrap, EntryPicks, Fixture, LivePlayer } from "./fpl/parse";
import type { PlayerProj } from "./fpl/project";
import { fixtureState, scoreTeam, type ScoredTeam } from "./fpl/score";
import { simulateTeams, winChance, type SimTeam } from "./fpl/sim";
import { liveSimTeam } from "./projections";
import { Replayer, type LogEntry } from "./recording";
import { describeChange, type StatLike } from "./describe";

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
  /**
   * Recorded gameweeks only: the moments within this slot when either team's points changed, from the live
   * recorder, with the win chance at each (the match clock and score as they stood). Replaces `games`.
   */
  events?: TimelineEvent[];
  /** Live: this slot is still being played; `win` is the latest recorded moment, not the slot's end. */
  inProgress?: boolean;
}

export interface TimelineEvent {
  /** Unix seconds. */
  t: number;
  /** Position within the slot, 0 at kickoff to 1 at about 2 hours after it. */
  frac: number;
  match: string;
  minute: number;
  score: string;
  win: number;
  movers: Mover[];
}

export interface Mover {
  name: string;
  side: "me" | "them";
  points: number;
  /** What they did, in words: "scores, assist". */
  what?: string;
  /** Their multiplier: 2 captain, 3 triple captain. */
  mult?: number;
  /** Recorded moments: the match minute when it happened. */
  minute?: number;
  /** When only one team owns him: whose player he is, and his points change for that team (after captaincy). */
  owner?: "me" | "them";
  delta?: number;
}

export interface Timeline {
  points: TimelinePoint[];
  /** Live: slots still to finish (none for a finished gameweek). */
  slotsLeft: number;
  /**
   * Live: what has happened in the matches being played now, i.e. what moved the chance from the last finished
   * kickoff to "now". Each match with its score and clock, and the players who scored in them (net, after captaincy).
   */
  playing: { matches: { match: string; score: string; minute: number }[]; movers: Mover[] };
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
  /** Live recorder log for this gameweek, with both teams' picks, if the week was recorded. */
  recorded?: { log: LogEntry[]; me: EntryPicks; them: EntryPicks } | null;
}): Timeline {
  const { me, them, fixtures, live, prov, projById, boot, runs, seed, recorded } = args;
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
  const statsIn = (id: number, ids: Set<number>): StatLike[] => [
    ...(live.get(id)?.explain ?? []).filter((x) => ids.has(x.fixtureId)).flatMap((x) => x.stats),
    ...[...(prov.get(id) ?? [])].filter(([fid]) => ids.has(fid)).map(([, v]) => ({ identifier: "bonus_provisional", value: v, points: v })),
  ];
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
      .map(([id, n]) => ({
        name: names.get(id) ?? `Player ${id}`,
        side: n > 0 ? ("me" as const) : ("them" as const),
        points: Math.abs(n),
        what: describeChange([], statsIn(id, ids), false) || undefined,
        ...((mm.get(id) ?? 0) > 0 && (tm.get(id) ?? 0) > 0
          ? {}
          : (mm.get(id) ?? 0) > 0
            ? { owner: "me" as const, delta: n, mult: mm.get(id) }
            : { owner: "them" as const, delta: -n, mult: tm.get(id) }),
      }));
  };

  const sim = (done: Set<number>) => {
    const [a, b] = simulateTeams([teamAt(me, done, projById, live, prov, boot), teamAt(them, done, projById, live, prov, boot)], runs, seed);
    return winChance(a, b);
  };

  const events = recorded && recorded.log.length ? cachedEvents(recorded, me, them, fixtures, projById, boot, seed, label) : null;

  const done = new Set<number>();
  const points: TimelinePoint[] = [{ kickoff: null, win: sim(done), matches: [], movers: [] }];
  let slotsLeft = 0;
  for (const [kickoff, fx] of slots) {
    if (!fx.every((f) => fixtureState(f) === "done")) {
      slotsLeft++;
      // Live with a recording: show this slot's moments so far; the "now" point carries on from them.
      const kick = Date.parse(kickoff) / 1000;
      const sofar = fx.some((f) => f.started)
        ? events?.filter((e) => fx.some((f) => f.id === e.fixtureId))
            .map((e) => ({ t: e.t, match: e.match, minute: e.minute, score: e.score, win: e.win, movers: e.movers, frac: Math.max(0, Math.min(1, (e.t - kick) / 7200)) }))
        : undefined;
      if (sofar?.length)
        points.push({ kickoff, win: sofar[sofar.length - 1].win, matches: fx.map(label), movers: [], events: sofar, inProgress: true });
      continue;
    }
    const before = new Set(done);
    const prevWin = points[points.length - 1].win;
    fx.forEach((f) => done.add(f.id));
    const win = sim(done);
    let games: TimelinePoint["games"];
    const kick = Date.parse(kickoff) / 1000;
    const slotEvents = events
      ?.filter((e) => fx.some((f) => f.id === e.fixtureId))
      .map((e) => ({ t: e.t, match: e.match, minute: e.minute, score: e.score, win: e.win, movers: e.movers, frac: Math.max(0, Math.min(1, (e.t - kick) / 7200)) }));
    if (slotEvents?.length) {
      // Recorded: real moments replace the per-match shares.
    } else if (fx.length > 1) {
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
    points.push({ kickoff, win, matches: fx.map(label), movers: moversIn(new Set(fx.map((f) => f.id)), 3), games, events: slotEvents?.length ? slotEvents : undefined });
  }
  const playingFx = fixtures.filter((f) => fixtureState(f) === "playing" && (teamIds.has(f.homeTeam) || teamIds.has(f.awayTeam)));
  const playing = {
    matches: playingFx.map((f) => ({ match: label(f), score: `${f.homeScore ?? 0}–${f.awayScore ?? 0}`, minute: f.minutes })),
    movers: moversIn(new Set(playingFx.map((f) => f.id)), 4),
  };
  return { points, slotsLeft, playing };
}

// Replaying a recording takes a second or two; the result only changes when the log grows.
const eventCache = new Map<string, ReturnType<typeof recordedEvents>>();
function cachedEvents(...args: Parameters<typeof recordedEvents>) {
  const [rec, me, them] = args;
  const key = [rec.log.length, rec.log[rec.log.length - 1]?.t, me.picks.map((p) => p.playerId).join(","), them.picks.map((p) => p.playerId).join(",")].join("|");
  let hit = eventCache.get(key);
  if (!hit) {
    hit = recordedEvents(...args);
    eventCache.set(key, hit);
    if (eventCache.size > 40) eventCache.delete(eventCache.keys().next().value!);
  }
  return hit;
}

/**
 * Replay a recorded gameweek: at each logged moment when either team's players changed (points, coming on or
 * going off) or a score changed in a match they are in, rebuild the live data and run the live simulation.
 */
function recordedEvents(
  rec: { log: LogEntry[]; me: EntryPicks; them: EntryPicks },
  me: ScoredTeam,
  them: ScoredTeam,
  fixtures: Fixture[],
  projById: Map<number, PlayerProj>,
  boot: Bootstrap,
  seed: number,
  label: (f: Fixture) => string,
): (Omit<TimelineEvent, "frac"> & { fixtureId: number })[] {
  const ids = new Set([...me.picks, ...them.picks].map((p) => p.playerId));
  const teamOf = (id: number) => boot.players.get(id)?.teamId;
  const fxIds = new Set(fixtures.filter((f) => [...ids].some((id) => teamOf(id) === f.homeTeam || teamOf(id) === f.awayTeam)).map((f) => f.id));
  const rp = new Replayer(rec.log, fixtures);
  const out: (Omit<TimelineEvent, "frac"> & { fixtureId: number })[] = [];
  const lastScore = new Map<number, string>();
  // Each picked player's contribution and stats at the last moment, to say what changed since.
  let prev = new Map<string, { c: number; stats: StatLike[] }>();
  rec.log.forEach((e, k) => {
    const players = e.p.filter((r) => ids.has(r[0]) && fxIds.has(r[1]));
    const scores = e.f.filter(([fid, , hs, as]) => fxIds.has(fid) && lastScore.get(fid) !== `${hs}-${as}`);
    for (const [fid, , hs, as] of e.f) lastScore.set(fid, `${hs}-${as}`);
    if (!players.length && !scores.length) return;
    rp.advance(k);
    const fx = rp.fixturesNow();
    const lv = rp.liveNow();
    const pb = provisionalBonus(fx);
    const a = scoreTeam(rec.me, lv, fx, boot, pb), b = scoreTeam(rec.them, lv, fx, boot, pb);
    const [sa, sb] = simulateTeams([liveSimTeam(a, projById, fx, lv, boot), liveSimTeam(b, projById, fx, lv, boot)], 2000, seed);
    // Net per player: when both teams own him, his points only count for the difference in multipliers.
    const next = new Map<string, { c: number; stats: StatLike[] }>();
    const rowFix = new Map(players.map((r) => [r[0], r[1]]));
    const net = new Map<number, { d: number; what: string; mults: number[]; owners: ("me" | "them")[]; raw: number; name: string; fid?: number }>();
    for (const [team, mine] of [[a, true], [b, false]] as const) {
      for (const p of team.picks) {
        const key = `${mine ? "m" : "t"}${p.playerId}`;
        const was = prev.get(key) ?? { c: 0, stats: [] };
        next.set(key, { c: p.contribution, stats: p.explain });
        const d = p.contribution - was.c;
        const o = net.get(p.playerId) ?? { d: 0, what: "", mults: [], owners: [], raw: 0, name: p.name };
        if (p.multiplier > 0) { o.mults.push(p.multiplier); o.owners.push(mine ? "me" : "them"); o.raw += d; }
        o.d += mine ? d : -d;
        if (d !== 0 && !o.what) o.what = describeChange(was.stats, p.explain, true);
        o.fid ??= rowFix.get(p.playerId) ?? p.fixtures.find((x) => x.state === "playing")?.fixtureId ?? p.fixtures[0]?.fixtureId;
        net.set(p.playerId, o);
      }
    }
    prev = next;
    const movers: Mover[] = [...net.values()].filter((o) => o.d !== 0).map((o) => ({
      name: o.name,
      side: o.d > 0 ? ("me" as const) : ("them" as const),
      points: Math.abs(o.d),
      what: o.what || undefined,
      ...(o.owners.length === 1 ? { owner: o.owners[0], delta: o.raw, mult: o.mults[0] } : {}),
      minute: fx.find((x) => x.id === o.fid)?.minutes,
    }));
    const fid = players[0]?.[1] ?? scores[0][0];
    const f = fx.find((x) => x.id === fid)!;
    out.push({
      t: e.t,
      fixtureId: fid,
      match: label(f),
      minute: f.minutes,
      score: `${f.homeScore ?? 0}–${f.awayScore ?? 0}`,
      win: winChance(sa, sb),
      movers: movers.sort((x, y) => y.points - x.points).slice(0, 3),
    });
  });
  return out;
}
