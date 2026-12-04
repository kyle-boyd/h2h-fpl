import type { Fixture, LivePlayer } from "./fpl/parse";

/** Pure parts of the live recorder (no I/O), so they can be tested outside Next. See recorder.ts. */

export const FLAG_STARTED = 1, FLAG_FT = 2, FLAG_DONE = 4;

/** [clock, home score, away score, flags] */
export type FxState = [number, number, number, number];
/** [minutes, on pitch 0/1, signature of the other stats] */
export type PlState = [number, number, string];
export interface State {
  v: 1;
  f: Record<string, FxState>;
  p: Record<string, PlState>;
  done?: boolean;
  last: number;
}
/** [identifier, value, points] */
export type Stat = [string, number, number];
/** [playerId, fixtureId, minutes, on 0/1, starts, saves, dc count, stats] */
export type PlRec = [number, number, number, number, number, number, number, Stat[]];
export interface LogEntry {
  t: number; // unix seconds
  f: [number, ...FxState][];
  p: PlRec[];
}


export const fxFlags = (f: Fixture) => (f.started ? FLAG_STARTED : 0) | (f.finishedProvisional ? FLAG_FT : 0) | (f.finished ? FLAG_DONE : 0);

/** Match clock per fixture: the most minutes any player has in it (FPL's fixture minute can stall). */
function clockOf(live: Map<number, LivePlayer>): Map<number, number> {
  const clock = new Map<number, number>();
  for (const p of live.values())
    for (const x of p.explain) {
      const m = x.stats.find((s) => s.identifier === "minutes")?.value ?? 0;
      clock.set(x.fixtureId, Math.max(clock.get(x.fixtureId) ?? 0, m));
    }
  return clock;
}

/** Compare FPL's live data with the last saved state: the new state, and a log entry of what changed. */
export function diffTick(prev: State, fixtures: Fixture[], live: Map<number, LivePlayer>, now: number): { next: State; entry: LogEntry } {
  const clock = clockOf(live);
  const next: State = { v: 1, f: {}, p: {}, last: Math.round(now / 1000) };
  const entry: LogEntry = { t: next.last, f: [], p: [] };
  for (const f of fixtures) {
    const s: FxState = [Math.max(f.minutes, clock.get(f.id) ?? 0), f.homeScore ?? 0, f.awayScore ?? 0, fxFlags(f)];
    next.f[f.id] = s;
    const o = prev.f[f.id];
    if (!o || o.some((v, i) => v !== s[i])) if (f.started) entry.f.push([f.id, ...s]);
  }

  for (const p of live.values()) {
    for (const x of p.explain) {
      const fx = next.f[x.fixtureId];
      if (!fx) continue;
      const mins = x.stats.find((s) => s.identifier === "minutes")?.value ?? 0;
      const others = x.stats.filter((s) => s.identifier !== "minutes");
      const sig = others.map((s) => `${s.identifier}:${s.value}:${s.points}`).join("|");
      const k = `${p.id}:${x.fixtureId}`;
      const o = prev.p[k];
      const clockMoved = fx[0] - (prev.f[x.fixtureId]?.[0] ?? 0) >= 2;
      const playing = (fx[3] & FLAG_STARTED) !== 0 && (fx[3] & FLAG_FT) === 0;
      const on = !o ? (mins > 0 && playing ? 1 : 0) : mins > o[0] ? 1 : clockMoved || !playing ? 0 : o[1];
      next.p[k] = [mins, on, sig];
      if (!o || o[2] !== sig || o[1] !== on || (o[0] === 0) !== (mins === 0)) {
        if (mins === 0 && !sig) continue; // never appeared: nothing to say
        entry.p.push([p.id, x.fixtureId, mins, on, p.starts, p.saves, p.dcCount, x.stats.map((s) => [s.identifier, s.value, s.points] as Stat)]);
      }
    }
  }

  next.done = fixtures.length > 0 && fixtures.every((f) => f.finished);
  return { next, entry };
}

/**
 * Rebuild FPL's live data and fixtures as they stood after `upTo` log entries (exclusive index), so the normal
 * live scoring and simulation can run on them. Provisional bonus is not recorded, so mid-match bonus is left
 * out until FPL confirms it.
 */
export class Replayer {
  private fx = new Map<number, FxState>();
  private pl = new Map<string, { rec: PlRec; atClock: number }>();
  private i = 0;
  constructor(private log: LogEntry[], private fixtures: Fixture[]) {}

  /** Apply entries up to and including index `k`. */
  advance(k: number) {
    for (; this.i <= k && this.i < this.log.length; this.i++) {
      const e = this.log[this.i];
      for (const [id, ...s] of e.f) this.fx.set(id, s as FxState);
      for (const r of e.p) this.pl.set(`${r[0]}:${r[1]}`, { rec: r, atClock: this.fx.get(r[1])?.[0] ?? 0 });
    }
  }

  fixturesNow(): Fixture[] {
    return this.fixtures.map((f) => {
      const s = this.fx.get(f.id);
      if (!s) return { ...f, started: false, finished: false, finishedProvisional: false, minutes: 0, homeScore: null, awayScore: null, bps: [], bonus: [] };
      const done = (s[3] & FLAG_DONE) !== 0;
      return {
        ...f,
        minutes: s[0],
        homeScore: s[1],
        awayScore: s[2],
        started: (s[3] & FLAG_STARTED) !== 0,
        finishedProvisional: (s[3] & FLAG_FT) !== 0,
        finished: done,
        bps: done ? f.bps : [],
        bonus: done ? f.bonus : [],
      };
    });
  }

  liveNow(): Map<number, LivePlayer> {
    const out = new Map<number, LivePlayer>();
    for (const { rec, atClock } of this.pl.values()) {
      const [id, fid, mins0, on, starts, saves, dc, stats] = rec;
      const clockNow = this.fx.get(fid)?.[0] ?? atClock;
      const mins = on ? Math.min(mins0 + Math.max(0, clockNow - atClock), 120) : mins0;
      const ex = stats.map(([identifier, value, points]) =>
        identifier === "minutes" ? { identifier, value: mins, points: mins >= 60 ? 2 : mins > 0 ? 1 : 0 } : { identifier, value, points },
      );
      if (!ex.some((s) => s.identifier === "minutes") && mins > 0) ex.push({ identifier: "minutes", value: mins, points: mins >= 60 ? 2 : 1 });
      const val = (idf: string) => ex.find((s) => s.identifier === idf)?.value ?? 0;
      const p = out.get(id) ?? {
        id, minutes: 0, totalPoints: 0, bonus: 0, bps: 0, starts: 0, goals: 0, assists: 0, xg: 0, xa: 0, saves: 0, yellow: 0, red: 0, dcCount: 0, explain: [],
      };
      p.minutes += mins;
      p.totalPoints += ex.reduce((a, s) => a + s.points, 0);
      p.bonus += val("bonus");
      p.starts = Math.max(p.starts, starts);
      p.goals += val("goals_scored");
      p.assists += val("assists");
      p.saves = Math.max(p.saves, saves);
      p.yellow += val("yellow_cards");
      p.red += val("red_cards");
      p.dcCount = Math.max(p.dcCount, dc);
      p.explain.push({ fixtureId: fid, stats: ex });
      out.set(id, p);
    }
    return out;
  }
}
