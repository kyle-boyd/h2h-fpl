// Monte Carlo simulation of the rest of a gameweek for a matchup.
// Each run samples every player's remaining events, then applies FPL's autosub
// and captaincy rules, giving a distribution of final team scores (ranges, win chance).
// Pure module: runs on the server (live) and in the browser (prep what-ifs).

import { RULES, type FixtureOutlook, type Pos } from "./model";

/** What is still to happen in one fixture for one player. */
export type Remaining =
  | { kind: "full"; key: string; o: FixtureOutlook } // fixture not started
  | {
      kind: "partial"; // fixture in progress
      key: string;
      o: FixtureOutlook;
      remFrac: number; // share of 90 minutes left
      status: "onPitch" | "subbedOff" | "unused";
      minutesNow: number;
      concededNow: number; // team goals conceded so far in this fixture
      dcNow: number; // defensive contribution actions so far
      dcDone: boolean; // already earned DC points
      savesNow: number;
      /** The bonus race in this fixture, so provisional bonus can still change. Absent: bonus stays as it is. */
      bonus?: BonusRace;
    };

/** A player's place in a live fixture's BPS race. */
export interface BonusRace {
  /** Bonus already counted in his current points (provisional, from BPS now). */
  now: number;
  bps: number;
  /** The leading other players in the fixture (up to 8), plus one entry per side for everyone else. */
  rivals: { bps: number; pos: Pos; sameTeam: boolean; onPitch: boolean; rest?: boolean }[];
}

export interface SimPlayer {
  id: number;
  pos: Pos;
  /** Points already scored (live), incl. provisional bonus. 0 before kickoff. */
  current: number;
  /** Has already played minutes this gameweek. */
  playedAlready: boolean;
  remaining: Remaining[];
}

export interface SimTeam {
  /** Slots 1-15 in order (index 0 = slot 1). */
  players: SimPlayer[];
  captainId: number | null;
  viceId: number | null;
  captainMult: number;
  benchBoost: boolean;
  hits: number;
  minPlay: Record<Pos, number>;
}

/**
 * What-if: events forced to happen in every simulated run.
 * Keys are fixture-team keys ("fixtureId:teamId") as in Remaining.key.
 */
export interface Forced {
  /** Extra goals conceded by a fixture-team (a what-if goal or assist for the other side). */
  goalsAgainst?: Record<string, number>;
  /** Fixture-teams that concede nothing more (a what-if clean sheet). */
  noMoreGoals?: string[];
  /** Fixture-teams that score nothing more (the other side keeps a clean sheet). */
  noMoreScoring?: string[];
  /** Fixed extra points per player (the goal or assist itself). */
  extra?: Record<number, number>;
  /** Players who must play (you cannot score from the bench). */
  mustPlay?: number[];
  /** BPS that goes with the extra points, for the live bonus race. */
  extraBps?: Record<number, number>;
}

export interface SimResult {
  mean: number;
  p10: number;
  p90: number;
  samples: Float64Array;
  /**
   * Expected points still to come from each fixture-team key ("fixtureId:teamId"),
   * after autosubs and captaincy. Excludes points already scored.
   */
  byKey: Record<string, number>;
}

// ---- random helpers (seeded so results don't flicker between refreshes) ----
function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}
function poisson(lambda: number, r: () => number): number {
  if (lambda <= 0) return 0;
  const L = Math.exp(-lambda);
  let k = 0;
  let p = 1;
  do {
    k++;
    p *= r();
  } while (p > L && k < 20);
  return k - 1;
}
const binom = (n: number, p: number, r: () => number) => {
  let k = 0;
  for (let i = 0; i < n; i++) if (r() < p) k++;
  return k;
};

/**
 * A player's goals (or assists) out of his team's goals in this run. Each team goal is his with chance
 * expected / teamExpected, which keeps his average but makes teammates rise and fall together: a team that
 * scores four gives several players returns, as happens in real gameweeks. Falls back to an independent draw
 * when the team's expected goals are unknown.
 */
function share(teamGoals: number, expected: number, teamExpected: number, r: () => number): number {
  if (!(teamExpected > 0)) return poisson(expected, r);
  return binom(teamGoals, Math.min(1, expected / teamExpected), r);
}

/**
 * Bonus follows returns: this season almost no player got bonus in a match without a goal, an assist or (for
 * goalkeepers and defenders) a clean sheet. Weights per return, relative to a goal, from GW 1-17 data.
 */
const BONUS_W = { assist: 0.35, cs: { 1: 0.55, 2: 0.22, 3: 0, 4: 0 } as Record<Pos, number> };
/**
 * Bonus per unit of returns, set so the player's average bonus stays bonus90 per 90 minutes played. Worked out
 * once per player and fixture: a clean sheet needs 60 minutes, and bonus stops at 3, so a high scorer needs a
 * higher rate per return than his average suggests (Haaland's two-goal games cannot give him 5 bonus).
 */
export function bonusRate(o: FixtureOutlook, pos: Pos): number {
  if (o.bonus90 <= 0) return 0;
  const p60 = o.pStart * o.p60IfStart;
  const n90 = (p60 * Math.max(60, o.minIfStart) + (o.pStart - p60) * 44.5 + o.pSub * o.minIfSub) / 90;
  const q = p60 * Math.exp(-o.teamConcede * Math.min(1, Math.max(60, o.minIfStart) / 90));
  const mg = o.goals90 * n90, ma = o.assists90 * n90, wcs = BONUS_W.cs[pos];
  const target = o.bonus90 * n90;
  const pois = (m: number, k: number) => { let p = Math.exp(-m); for (let i = 1; i <= k; i++) p *= m / i; return p; };
  const pg = Array.from({ length: 7 }, (_, k) => pois(mg, k)), pa = Array.from({ length: 5 }, (_, k) => pois(ma, k));
  const mean = (c: number) => {
    let e = 0;
    for (let g = 0; g < 7; g++) for (let a = 0; a < 5; a++) {
      const w = g + BONUS_W.assist * a, p = pg[g] * pa[a];
      e += p * ((1 - q) * Math.min(3, c * w) + q * Math.min(3, c * (w + wcs)));
    }
    return e;
  };
  if (mean(50) <= target) return 50;
  let lo = 0, hi = 50;
  for (let i = 0; i < 30; i++) { const mid = (lo + hi) / 2; if (mean(mid) < target) lo = mid; else hi = mid; }
  return (lo + hi) / 2;
}

// samplePart's second result (did the player play), kept in a variable rather than a returned pair: it runs
// millions of times per page, and allocating a pair each time was a large share of the cost.
let sampledPlayed = false;
const done = (pts: number, played: boolean) => { sampledPlayed = played; return pts; };

/** Sample one player's remaining points in one fixture. Returns the points; whether they played is in sampledPlayed. */
function samplePart(
  rem: Remaining, pos: Pos, teamGoalsAgainst: number, teamGoalsFor: number, lambdaFor: number, bRate: number, r: () => number, force = false, noScoring = false,
): number {
  // Random draws always happen, so forced and baseline runs stay on the same random numbers.
  const attack = noScoring ? 0 : 1;
  const o = rem.o;
  if (rem.kind === "full") {
    const u = r();
    let mins = 0;
    if (u < o.pStart) mins = r() < o.p60IfStart ? Math.max(60, o.minIfStart) : 30 + r() * 29;
    else if (u < o.pStart + o.pSub) mins = Math.max(1, o.minIfSub * (0.5 + r()));
    if (force && mins < 60) mins = Math.max(60, o.minIfStart); // forced to play: assume he starts
    if (mins === 0) return done(0, false);
    const f = Math.min(1, mins / 90);
    let pts = mins >= 60 ? 2 : 1;
    const goals = attack * share(teamGoalsFor, o.goals90 * f, lambdaFor, r);
    const assists = attack * share(teamGoalsFor, o.assists90 * f, lambdaFor, r);
    pts += goals * RULES.goal[pos] + assists * RULES.assist;
    const ga = binom(teamGoalsAgainst, f, r);
    const cs = mins >= 60 && ga === 0;
    if (cs) pts += RULES.cleanSheet[pos];
    if (RULES.concedes[pos]) pts -= Math.floor(ga / 2);
    if (pos === 1) pts += Math.floor(poisson(o.saves90 * f, r) / 3);
    // 0-3 bonus with the right average: three chances at one point each (a plain capped draw loses average).
    pts += binom(3, Math.min(1, (bRate * (goals + BONUS_W.assist * assists + (cs ? BONUS_W.cs[pos] : 0))) / 3), r);
    if (pos !== 1 && mins >= 45 && r() < o.dcPerStart) pts += RULES.dcPoints;
    pts += o.cards90 * f; // small expected value; not worth sampling
    return done(pts, true);
  }

  // ---- fixture in progress ----
  if (rem.status === "subbedOff")
    return done(rem.bonus ? bonusSwing(rem.bonus, pos, 0, 0, 0, noScoring ? 0 : teamGoalsFor, teamGoalsAgainst, r) : 0, rem.minutesNow > 0);
  let minsLeft = rem.remFrac * 90;
  let minutesNow = rem.minutesNow;
  if (rem.status === "unused") {
    // Might still come on: chance scales with time left.
    if (r() >= o.pSub * Math.min(1, rem.remFrac * 1.5) && !force) return done(0, false);
    minsLeft *= 0.4 + 0.6 * r() * 0.5;
    minutesNow = 0;
  }
  const f = minsLeft / 90;
  let delta = 0;
  if (minutesNow === 0) delta += 1; // appearance point on coming on
  const finalMins = minutesNow + minsLeft;
  if (minutesNow < 60 && finalMins >= 60) delta += 1;
  const goals = attack * share(teamGoalsFor, o.goals90 * f, lambdaFor, r);
  const assists = attack * share(teamGoalsFor, o.assists90 * f, lambdaFor, r);
  delta += goals * RULES.goal[pos] + assists * RULES.assist;
  // Goals conceded from here on (shared team sample, already scaled to time left).
  const gaNew = binom(teamGoalsAgainst, Math.min(1, minsLeft / Math.max(1, rem.remFrac * 90)), r);
  const csPts = RULES.cleanSheet[pos];
  const csNow = minutesNow >= 60 && rem.concededNow === 0; // already in current points
  const csFinal = finalMins >= 60 && rem.concededNow + gaNew === 0;
  delta += (csFinal ? csPts : 0) - (csNow ? csPts : 0);
  if (RULES.concedes[pos]) delta -= Math.floor((rem.concededNow + gaNew) / 2) - Math.floor(rem.concededNow / 2);
  if (pos === 1) {
    const s = poisson(o.saves90 * f, r);
    delta += Math.floor((rem.savesNow + s) / 3) - Math.floor(rem.savesNow / 3);
  }
  if (pos !== 1 && !rem.dcDone) {
    const need = pos === 2 ? 10 : 12;
    const pace = minutesNow > 10 ? (rem.dcNow / minutesNow) * 90 : need * 0.6;
    if (rem.dcNow + poisson(pace * f, r) >= need) delta += RULES.dcPoints;
  }
  delta += o.cards90 * f;
  if (rem.bonus) delta += bonusSwing(rem.bonus, pos, f, goals, assists, attack ? teamGoalsFor : 0, teamGoalsAgainst, r);
  return done(delta, true);
}

// ---- live bonus: the rest of the BPS race ----
// BPS for a goal by position, and for an assist; a steady trickle from passes, tackles and so on while on the
// pitch; random noise for everything else. The bonus race is drawn per player (rivals are not shared between
// two picked players in the same fixture), and clean-sheet BPS changes are left out. "Everyone else" on a side
// (rest) only counts in the race in a run where one of them scores.
export const GOAL_BPS = { 1: 12, 2: 12, 3: 18, 4: 24 } as Record<Pos, number>;
export const ASSIST_BPS = 9;
const BPS_PER_MIN = 0.15;
const BPS_SD_90 = 5;
function normal(r: () => number): number {
  return Math.sqrt(-2 * Math.log(r() || 1e-12)) * Math.cos(2 * Math.PI * r());
}
const rivalBps = new Float64Array(16);
const restHit = new Uint8Array(16);

/**
 * Change from the provisional bonus counted now to the bonus at full time, in one run.
 * `f` is his share of 90 minutes still to play (0 if off); goals and assists are his in this run; teamFor and
 * teamAgainst are his team's goals and goals conceded in the rest of the match in this run.
 */
function bonusSwing(b: BonusRace, pos: Pos, f: number, goals: number, assists: number, teamFor: number, teamAgainst: number, r: () => number): number {
  const left = Math.max(f, b.rivals.some((x) => x.onPitch) ? 0.05 : 0);
  const mine = b.bps + (f > 0 ? BPS_PER_MIN * 90 * f + BPS_SD_90 * Math.sqrt(f) * normal(r) : 0) + goals * GOAL_BPS[pos] + assists * ASSIST_BPS;
  const n = Math.min(b.rivals.length, rivalBps.length);
  for (let i = 0; i < n; i++) {
    const x = b.rivals[i];
    rivalBps[i] = x.bps + (x.onPitch ? BPS_PER_MIN * 90 * left + BPS_SD_90 * Math.sqrt(left) * normal(r) : 0);
    restHit[i] = 0;
  }
  // Goals he did not score or assist go to rivals on the pitch, by position.
  const give = (sameTeam: boolean, count: number, amount: (p: Pos) => number) => {
    for (let g = 0; g < count; g++) {
      let tot = 0;
      for (let i = 0; i < n; i++) { const x = b.rivals[i]; if (x.onPitch && x.sameTeam === sameTeam) tot += attackWeight(x); }
      if (tot <= 0) return;
      let u = r() * tot;
      for (let i = 0; i < n; i++) {
        const x = b.rivals[i];
        if (!x.onPitch || x.sameTeam !== sameTeam) continue;
        u -= attackWeight(x);
        if (u <= 0) {
          const a = amount(x.pos);
          rivalBps[i] += a;
          if (x.rest && a > ASSIST_BPS) restHit[i] = 1; // someone outside the leaders scored: he joins the race
          break;
        }
      }
    }
  };
  give(true, Math.max(0, teamFor - goals), (p) => GOAL_BPS[p]);
  give(true, Math.max(0, teamFor - assists), () => (r() < 0.75 ? ASSIST_BPS : 0));
  give(false, teamAgainst, (p) => GOAL_BPS[p]);
  give(false, teamAgainst, () => (r() < 0.75 ? ASSIST_BPS : 0));
  let above = 0;
  for (let i = 0; i < n; i++) if ((!b.rivals[i].rest || restHit[i]) && rivalBps[i] > mine) above++;
  const final = above === 0 ? 3 : above === 1 ? 2 : above === 2 ? 1 : 0;
  return final - b.now;
}
const attackWeight = (x: { pos: Pos; rest?: boolean }) => (x.rest ? 4 : x.pos === 4 ? 3 : x.pos === 3 ? 2 : x.pos === 2 ? 0.7 : 0);

/** Simulate a team many times, applying autosubs and captaincy each run. */
export function simulateTeams(teams: SimTeam[], runs = 3000, seed = 7, forced: Forced = {}): SimResult[] {
  const addGa = forced.goalsAgainst ?? {};
  const zeroGa = new Set(forced.noMoreGoals ?? []);
  const extra = forced.extra ?? {};
  const mustPlay = new Set(forced.mustPlay ?? []);
  const noScoring = new Set(forced.noMoreScoring ?? []);
  const r = rng(seed);
  const out = teams.map(() => new Float64Array(runs));

  // Fixture-team keys as indexes into flat arrays, in first-seen order (the order goals are drawn in).
  const keyIdx = new Map<string, number>();
  for (const t of teams) for (const p of t.players) for (const rem of p.remaining) if (!keyIdx.has(rem.key)) keyIdx.set(rem.key, keyIdx.size);
  const keys = [...keyIdx.keys()];
  const nk = keys.length;
  // Expected goals against per fixture-team key (time-left scaled for fixtures in progress).
  const lambda = new Float64Array(nk);
  const lambdaFor = new Float64Array(nk);
  const seen = new Uint8Array(nk);
  for (const t of teams)
    for (const p of t.players)
      for (const rem of p.remaining) {
        const k = keyIdx.get(rem.key)!;
        if (!seen[k]) {
          seen[k] = 1;
          const frac = rem.kind === "partial" ? rem.remFrac : 1;
          lambda[k] = rem.o.teamConcede * frac;
          lambdaFor[k] = (rem.o.teamScore ?? 0) * frac;
        }
      }
  // A team's goals are the goals its opponent in the same fixture concedes, when both sides are in the
  // simulation; otherwise they get a draw of their own.
  const oppIdx = keys.map((k, i) => {
    const [fid] = k.split(":");
    return keys.findIndex((x, j) => j !== i && x.split(":")[0] === fid);
  });
  const gaDraw = new Float64Array(nk);
  const gf = new Float64Array(nk);
  // One draw per player per fixture, shared by every team that owns him: in a head to head both teams often
  // have the same player (often the same captain), and his goals must count for both in the same run.
  const slotIdx = new Map<string, number>();
  for (const t of teams) for (const p of t.players) for (const rem of p.remaining) {
    const sk = `${p.id}|${rem.key}`;
    if (!slotIdx.has(sk)) slotIdx.set(sk, slotIdx.size);
  }
  const ns = slotIdx.size;
  const sVal = new Float64Array(ns), sPlayed = new Uint8Array(ns), sDone = new Uint8Array(ns);
  const zero = keys.map((k) => zeroGa.has(k));
  const add = keys.map((k) => addGa[k] ?? 0);
  const ga = new Float64Array(nk);

  // Per team and player, everything that does not change between runs.
  const prep = teams.map((t) => ({
    t,
    plan: new TeamPlan(t),
    players: t.players.map((p) => ({
      p,
      base: p.current + (extra[p.id] ?? 0),
      playedBase: p.playedAlready || p.id in extra,
      force: mustPlay.has(p.id),
      rems: p.remaining.map((r0) => {
        const rem = withBps(r0, forced.extraBps?.[p.id]);
        return { rem, k: keyIdx.get(rem.key)!, bRate: rem.kind === "full" ? bonusRate(rem.o, p.pos) : 0, s: slotIdx.get(`${p.id}|${rem.key}`)!, noScore: noScoring.has(rem.key) };
      }),
    })),
    part: t.players.map((p) => new Float64Array(p.remaining.length)),
    byKey: new Float64Array(nk),
    keyOrder: [] as number[], // keys in the order they first got points (the order of the old Map)
    touched: new Uint8Array(nk),
  }));

  const pts = new Float64Array(15);
  const played = new Uint8Array(15);
  const mult = new Float64Array(15);
  for (let i = 0; i < runs; i++) {
    // Always draw, then override, so forced and baseline runs use the same random numbers.
    for (let k = 0; k < nk; k++) {
      const n = poisson(lambda[k], r);
      gaDraw[k] = zero[k] ? 0 : n;
      ga[k] = zero[k] ? 0 : n + add[k];
      gf[k] = poisson(lambdaFor[k], r);
    }
    // Forced extra goals (add) are already in the scorer's fixed points, so they are not shared out again.
    for (let k = 0; k < nk; k++) if (oppIdx[k] >= 0) gf[k] = gaDraw[oppIdx[k]];
    sDone.fill(0);
    for (let ti = 0; ti < prep.length; ti++) {
      const tp = prep[ti];
      const ps = tp.players;
      for (let j = 0; j < ps.length; j++) {
        const pp = ps[j];
        let total = pp.base;
        let pl = pp.playedBase;
        const part = tp.part[j];
        for (let q = 0; q < pp.rems.length; q++) {
          const rr = pp.rems[q];
          if (!sDone[rr.s]) {
            sVal[rr.s] = samplePart(rr.rem, pp.p.pos, ga[rr.k], rr.noScore ? 0 : gf[rr.k], lambdaFor[rr.k], rr.bRate, r, pp.force, rr.noScore);
            sPlayed[rr.s] = sampledPlayed ? 1 : 0;
            sDone[rr.s] = 1;
          }
          const x = sVal[rr.s];
          part[q] = x;
          total += x;
          pl = pl || sPlayed[rr.s] === 1;
        }
        pts[j] = total;
        played[j] = pl ? 1 : 0;
      }
      out[ti][i] = tp.plan.score(pts, played, mult);
      for (let j = 0; j < ps.length; j++) {
        if (!mult[j]) continue;
        const rems = ps[j].rems, part = tp.part[j];
        for (let q = 0; q < rems.length; q++) {
          const k = rems[q].k;
          if (!tp.touched[k]) { tp.touched[k] = 1; tp.keyOrder.push(k); }
          tp.byKey[k] += part[q] * mult[j];
        }
      }
    }
  }
  return out.map((s, ti) => {
    const sorted = Float64Array.from(s).sort();
    const q = (x: number) => sorted[Math.min(sorted.length - 1, Math.floor(x * sorted.length))];
    const bk: Record<string, number> = {};
    for (const k of prep[ti].keyOrder) bk[keys[k]] = prep[ti].byKey[k] / runs;
    return { mean: s.reduce((a, b) => a + b, 0) / s.length, p10: q(0.1), p90: q(0.9), samples: s, byKey: bk };
  });
}

/** A live remaining with forced extra BPS added to the player's bonus race (a what-if goal brings its BPS). */
function withBps(rem: Remaining, extra: number | undefined): Remaining {
  if (!extra || rem.kind !== "partial" || !rem.bonus) return rem;
  return { ...rem, bonus: { ...rem.bonus, bps: rem.bonus.bps + extra } };
}

/** FPL's autosub and captaincy rules for one team, with what does not change between runs worked out once. */
class TeamPlan {
  private n: number;
  private pos: Uint8Array;
  private ci: number;
  private vi: number;
  private counts: Uint8Array;
  private used: Uint8Array;
  private c = new Int32Array(5);
  constructor(private t: SimTeam) {
    this.n = t.players.length;
    this.pos = Uint8Array.from(t.players.map((p) => p.pos));
    this.ci = t.players.findIndex((p) => p.id === t.captainId);
    this.vi = t.players.findIndex((p) => p.id === t.viceId);
    this.counts = new Uint8Array(this.n);
    this.used = new Uint8Array(this.n);
  }
  score(pts: Float64Array, played: Uint8Array, mult: Float64Array): number {
    const { t, n, pos, counts, used, c } = this;
    for (let j = 0; j < n; j++) counts[j] = t.benchBoost || j < 11 ? 1 : 0;
    if (!t.benchBoost) {
      used.fill(0);
      for (let j = 0; j < 11 && j < n; j++) {
        if (played[j]) continue;
        for (let b = 11; b < n; b++) {
          if (used[b] || !played[b]) continue;
          const sp = pos[j], bp = pos[b];
          if ((sp === 1) !== (bp === 1)) continue;
          c[1] = 0; c[2] = 0; c[3] = 0; c[4] = 0;
          for (let k = 0; k < n; k++) if (counts[k] && k !== j) c[pos[k]]++;
          c[bp]++;
          if (c[1] !== 1 || c[2] < t.minPlay[2] || c[3] < t.minPlay[3] || c[4] < t.minPlay[4]) continue;
          counts[j] = 0;
          counts[b] = 1;
          used[b] = 1;
          break;
        }
      }
    }
    const ci = this.ci, vi = this.vi;
    const capIdx = ci >= 0 && played[ci] ? ci : vi >= 0 && played[vi] && counts[vi] ? vi : -1;
    let total = -t.hits;
    for (let j = 0; j < n; j++) {
      mult[j] = counts[j] ? (j === capIdx ? t.captainMult : 1) : 0;
      total += pts[j] * mult[j];
    }
    return total;
  }
}

/** Chance that team A beats team B (draw counts half), from paired samples. */
export function winChance(a: SimResult, b: SimResult): number {
  let w = 0;
  const n = Math.min(a.samples.length, b.samples.length);
  for (let i = 0; i < n; i++) {
    const d = a.samples[i] - b.samples[i];
    w += Math.abs(d) < 0.5 ? 0.5 : d > 0 ? 1 : 0;
  }
  return w / n;
}

/** Spread of the final margin (A minus B) from paired samples: not the same as subtracting the two ranges. */
export function marginStats(a: SimResult, b: SimResult): { mean: number; p10: number; p90: number } {
  const n = Math.min(a.samples.length, b.samples.length);
  const d = new Float64Array(n);
  for (let i = 0; i < n; i++) d[i] = a.samples[i] - b.samples[i];
  d.sort();
  const q = (x: number) => d[Math.min(n - 1, Math.floor(x * n))];
  return { mean: a.mean - b.mean, p10: q(0.1), p90: q(0.9) };
}

/** Win chance as text; never claims certainty from a simulation. */
export function formatChance(p: number): string {
  if (p >= 0.995) return ">99%";
  if (p <= 0.005) return "<1%";
  return `${Math.round(p * 100)}%`;
}
