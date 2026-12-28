// Component projection model.
//
// Expected points = minutes (appearance points)
//                 + goals and assists from xG / xA per 90, adjusted for opponent and venue
//                 + clean sheet and goals conceded from team-level expected goals against
//                 + saves, bonus, defensive contribution, cards from per-90 rates
//
// Every rate is recency-weighted and shrunk toward a position prior, so small
// samples don't produce extreme projections. Pure module: no fetching.

export type Pos = 1 | 2 | 3 | 4;

/** One player's stats in one finished gameweek (summed over that gameweek's fixtures). */
export interface GwStat {
  minutes: number;
  starts: number;
  goals: number;
  assists: number;
  xg: number;
  xa: number;
  saves: number;
  bonus: number;
  dcHit: number; // matches where defensive contribution points were earned
  yellow: number;
  red: number;
  points: number;
  fixtures: number; // team fixtures that gameweek (0 = blank)
}

export interface GwInput {
  gw: number;
  stats: Map<number, GwStat>;
  /** Fixtures that gameweek: teams and final score. */
  fixtures: { home: number; away: number; homeGoals: number | null; awayGoals: number | null }[];
}

export interface PlayerInfo {
  id: number;
  team: number;
  pos: Pos;
  cost: number; // tenths
}

export interface Params {
  decay: number; // weight multiplier per gameweek of age
  shrinkStarts: number; // prior strength in team fixtures
  shrink90: number; // prior strength for per-90 rates, in 90s
  shrinkTeam: number; // prior strength for team ratings, in matches
  homeAdv: number; // multiplier on home attack (and 1/homeAdv on away)
  xgWeight: number; // share of xG (vs actual goals) in scoring rate
  priceExp: number; // how much price scales the attacking prior
  startPrior: number; // prior start chance for a player with no data (scaled by price)
}

export const DEFAULT_PARAMS: Params = {
  decay: 0.85,
  shrinkStarts: 1,
  shrink90: 4,
  shrinkTeam: 4,
  homeAdv: 1.1,
  xgWeight: 0.7,
  priceExp: 1,
  startPrior: 0.8,
};

export const RULES = {
  goal: { 1: 10, 2: 6, 3: 5, 4: 4 } as Record<Pos, number>,
  assist: 3,
  cleanSheet: { 1: 4, 2: 4, 3: 1, 4: 0 } as Record<Pos, number>,
  concedes: { 1: true, 2: true, 3: false, 4: false } as Record<Pos, boolean>,
  dcPoints: 2,
};

interface Rates {
  pStart: number;
  minIfStart: number;
  p60IfStart: number;
  pSubApp: number; // chance of a sub appearance when not starting
  minIfSub: number;
  xg90: number;
  xa90: number;
  saves90: number;
  bonus90: number;
  dcPerStart: number;
  yellow90: number;
  red90: number;
}

export interface TeamRating {
  attack: number; // goals for per match relative to league average
  defence: number; // goals against per match relative to league average
}

export interface ModelState {
  params: Params;
  rates: Map<number, Rates>;
  teams: Map<number, TeamRating>;
  leagueGoals: number; // average goals per team per match
  /** League-wide calibration: FPL assists per xA, goals per xG, clean sheet scale. */
  assistScale: number;
  goalScale: number;
  csScale: number;
  info: Map<number, PlayerInfo>;
}

/** Per-fixture outlook for one player, used for both the mean and simulation. */
export interface FixtureOutlook {
  csScale: number;
  pStart: number;
  minIfStart: number;
  p60IfStart: number;
  pSub: number; // P(sub appearance)
  minIfSub: number;
  goals90: number; // expected goals per 90 in this fixture
  assists90: number;
  teamConcede: number; // team's expected goals against (full match)
  teamScore: number; // team's expected goals for (full match); the simulation shares these out among its players
  saves90: number;
  bonus90: number;
  dcPerStart: number;
  cards90: number; // expected card points per 90 (negative)
}

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));

export function buildModel(history: GwInput[], players: PlayerInfo[], params: Params = DEFAULT_PARAMS): ModelState {
  const sorted = [...history].sort((a, b) => a.gw - b.gw);
  const latest = sorted.length ? sorted[sorted.length - 1].gw : 0;
  const w = (gw: number) => params.decay ** (latest - gw);
  const info = new Map(players.map((p) => [p.id, p]));

  // ---- team ratings from actual goals for/against (recency weighted) ----
  // (Team xG would be better, but per-fixture xG isn't split for double gameweeks; goals with
  // shrinkage are a reasonable v1 and are what clean sheets actually depend on.)
  const tf = new Map<number, { gf: number; ga: number; n: number }>();
  let totalGoals = 0;
  let totalTeamMatches = 0;
  for (const g of sorted) {
    for (const f of g.fixtures) {
      if (f.homeGoals === null || f.awayGoals === null) continue;
      const wt = w(g.gw);
      for (const [team, gf, ga] of [
        [f.home, f.homeGoals, f.awayGoals],
        [f.away, f.awayGoals, f.homeGoals],
      ] as const) {
        const t = tf.get(team) ?? { gf: 0, ga: 0, n: 0 };
        t.gf += gf * wt;
        t.ga += ga * wt;
        t.n += wt;
        tf.set(team, t);
      }
      totalGoals += f.homeGoals + f.awayGoals;
      totalTeamMatches += 2;
    }
  }
  const leagueGoals = totalTeamMatches ? totalGoals / totalTeamMatches : 1.35;
  const teams = new Map<number, TeamRating>();
  for (const [team, t] of tf) {
    const k = params.shrinkTeam;
    teams.set(team, {
      attack: (t.gf + k * leagueGoals) / (t.n + k) / leagueGoals,
      defence: (t.ga + k * leagueGoals) / (t.n + k) / leagueGoals,
    });
  }

  // ---- weighted sums per player ----
  type Acc = {
    tf: number; starts: number; minStart: number; started60: number;
    notStart: number; subApps: number; minSub: number;
    n90: number; xg: number; goals: number; xa: number; assists: number;
    saves: number; bonus: number; dc: number; yellow: number; red: number;
  };
  const acc = new Map<number, Acc>();
  for (const g of sorted) {
    const wt = w(g.gw);
    for (const [id, s] of g.stats) {
      if (s.fixtures === 0) continue;
      const a = acc.get(id) ?? {
        tf: 0, starts: 0, minStart: 0, started60: 0, notStart: 0, subApps: 0, minSub: 0,
        n90: 0, xg: 0, goals: 0, xa: 0, assists: 0, saves: 0, bonus: 0, dc: 0, yellow: 0, red: 0,
      };
      const starts = Math.min(s.starts, s.fixtures);
      a.tf += wt * s.fixtures;
      a.starts += wt * starts;
      if (starts > 0) {
        // Minutes from sub appearances can't be separated in a double gameweek; fine for v1.
        a.minStart += wt * s.minutes;
        a.started60 += wt * (s.minutes / starts >= 60 ? starts : 0);
      }
      const nonStarts = s.fixtures - starts;
      a.notStart += wt * nonStarts;
      if (starts === 0 && s.minutes > 0) {
        a.subApps += wt;
        a.minSub += wt * s.minutes;
      }
      a.n90 += (wt * s.minutes) / 90;
      a.xg += wt * s.xg;
      a.goals += wt * s.goals;
      a.xa += wt * s.xa;
      a.assists += wt * s.assists;
      a.saves += wt * s.saves;
      a.bonus += wt * s.bonus;
      a.dc += wt * s.dcHit;
      a.yellow += wt * s.yellow;
      a.red += wt * s.red;
      acc.set(id, a);
    }
  }

  // ---- league-wide calibration (unweighted, whole history) ----
  let sxa = 0, sa = 0, sxg = 0, sg = 0;
  for (const g of sorted) for (const s of g.stats.values()) { sxa += s.xa; sa += s.assists; sxg += s.xg; sg += s.goals; }
  const assistScale = sxa > 5 ? clamp(sa / sxa, 0.8, 1.6) : 1.2;
  const goalScale = sxg > 5 ? clamp(sg / sxg, 0.8, 1.25) : 1;
  // Clean sheets: actual rate vs what Poisson with each team's rating predicts.
  let csActual = 0, csPred = 0;
  for (const g of sorted) for (const f of g.fixtures) {
    if (f.homeGoals === null || f.awayGoals === null) continue;
    csActual += (f.awayGoals === 0 ? 1 : 0) + (f.homeGoals === 0 ? 1 : 0);
    const h = teams.get(f.home) ?? { attack: 1, defence: 1 }, a = teams.get(f.away) ?? { attack: 1, defence: 1 };
    csPred += Math.exp(-leagueGoals * a.attack * h.defence / params.homeAdv) + Math.exp(-leagueGoals * h.attack * a.defence * params.homeAdv);
  }
  const csScale = csPred > 5 ? clamp(csActual / csPred, 0.8, 1.5) : 1;

  // ---- position priors (minutes-weighted league averages for regular players) ----
  const prior = new Map<Pos, { xg90: number; xa90: number; saves90: number; bonus90: number; dc: number; yel90: number; red90: number; cost: number }>();
  for (const pos of [1, 2, 3, 4] as Pos[]) {
    let n90 = 0, xg = 0, xa = 0, sv = 0, bn = 0, dc = 0, st = 0, y = 0, r = 0, cost = 0, nc = 0;
    for (const [id, a] of acc) {
      const p = info.get(id);
      if (!p || p.pos !== pos || a.n90 < 3) continue;
      n90 += a.n90; xg += a.xg; xa += a.xa; sv += a.saves; bn += a.bonus; dc += a.dc; st += a.starts;
      y += a.yellow; r += a.red; cost += p.cost; nc++;
    }
    prior.set(pos, {
      xg90: n90 ? xg / n90 : 0.1,
      xa90: n90 ? xa / n90 : 0.1,
      saves90: n90 ? sv / n90 : 0,
      bonus90: n90 ? bn / n90 : 0.2,
      dc: st ? dc / st : 0,
      yel90: n90 ? y / n90 : 0.1,
      red90: n90 ? r / n90 : 0.005,
      cost: nc ? cost / nc : 50,
    });
  }

  const rates = new Map<number, Rates>();
  for (const p of players) {
    const a = acc.get(p.id);
    const pr = prior.get(p.pos)!;
    const priceF = clamp((p.cost / pr.cost) ** params.priceExp, 0.5, 2.5);
    const K = params.shrink90;
    const shrink = (x: number, priorRate: number) => (x + K * priorRate) / ((a?.n90 ?? 0) + K);
    const goalRate = a ? params.xgWeight * a.xg + (1 - params.xgWeight) * a.goals : 0;
    const assistRate = a ? params.xgWeight * a.xa + (1 - params.xgWeight) * a.assists : 0;
    // Start prior: cheap players rarely start; price is a decent proxy for nailedness when data is thin.
    const startPrior = clamp(params.startPrior * priceF, 0.05, 0.9);
    const ks = params.shrinkStarts;
    rates.set(p.id, {
      pStart: a ? (a.starts + ks * startPrior) / (a.tf + ks) : startPrior * 0.5,
      minIfStart: a && a.starts > 0.3 ? clamp(a.minStart / a.starts, 45, 90) : 80,
      p60IfStart: a && a.starts > 0.3 ? clamp((a.started60 + 1 * 0.8) / (a.starts + 1), 0.2, 1) : 0.8,
      pSubApp: a ? (a.subApps + 1 * 0.2) / (a.notStart + 1) : 0.15,
      minIfSub: a && a.subApps > 0.3 ? clamp(a.minSub / a.subApps, 5, 45) : 20,
      xg90: shrink(goalRate, pr.xg90 * priceF),
      xa90: shrink(assistRate, pr.xa90 * priceF),
      saves90: shrink(a?.saves ?? 0, pr.saves90),
      bonus90: shrink(a?.bonus ?? 0, pr.bonus90 * priceF),
      dcPerStart: a ? (a.dc + 2 * pr.dc) / (a.starts + 2) : pr.dc,
      yellow90: shrink(a?.yellow ?? 0, pr.yel90),
      red90: shrink(a?.red ?? 0, pr.red90),
    });
  }

  return { params, rates, teams, leagueGoals, assistScale, goalScale, csScale, info };
}

/** Outlook for one player in one fixture. `availability` is FPL's chance of playing (0..1). */
export function outlook(
  m: ModelState,
  playerId: number,
  fixture: { opponent: number; home: boolean },
  availability: number,
): FixtureOutlook | null {
  const r = m.rates.get(playerId);
  const p = m.info.get(playerId);
  if (!r || !p) return null;
  const own = m.teams.get(p.team) ?? { attack: 1, defence: 1 };
  const opp = m.teams.get(fixture.opponent) ?? { attack: 1, defence: 1 };
  const venue = fixture.home ? m.params.homeAdv : 1 / m.params.homeAdv;
  // Player rates already reflect their own team's strength; adjust only for this opponent and venue.
  const attackMult = opp.defence * venue;
  const teamConcede = m.leagueGoals * opp.attack * own.defence / venue;
  return {
    csScale: m.csScale,
    pStart: r.pStart * availability,
    minIfStart: r.minIfStart,
    p60IfStart: r.p60IfStart,
    pSub: (1 - r.pStart) * r.pSubApp * availability,
    minIfSub: r.minIfSub,
    goals90: r.xg90 * attackMult * m.goalScale ** m.params.xgWeight,
    assists90: r.xa90 * attackMult * m.assistScale ** m.params.xgWeight,
    teamConcede,
    teamScore: m.leagueGoals * own.attack * opp.defence * venue,
    saves90: r.saves90 * (opp.attack / 1),
    bonus90: r.bonus90,
    dcPerStart: r.dcPerStart,
    cards90: -(r.yellow90 + 3 * r.red90),
  };
}

/** P(X >= 2k) style helper: expected floor(G/2) for Poisson(lambda). */
function expectedHalfFloor(lambda: number): number {
  let p = Math.exp(-lambda);
  let e = 0;
  for (let k = 0; k < 15; k++) {
    if (k > 0) p *= lambda / k;
    e += Math.floor(k / 2) * p;
  }
  return e;
}

/** Expected points from one fixture outlook. */
export function expectedPoints(o: FixtureOutlook, pos: Pos): number {
  const pStartPlay = o.pStart;
  const p60 = o.pStart * o.p60IfStart;
  const pPlay = o.pStart + o.pSub;
  const mins = o.pStart * o.minIfStart + o.pSub * o.minIfSub;
  const n90 = mins / 90;
  const appearance = 2 * p60 + 1 * (pPlay - p60);
  const attack = n90 * (o.goals90 * RULES.goal[pos] + o.assists90 * RULES.assist);
  // Clean sheet needs 60+ minutes; assume the player is on for ~ the whole match then.
  const pCS = Math.min(0.95, Math.exp(-o.teamConcede) * o.csScale);
  const cs = p60 * pCS * RULES.cleanSheet[pos];
  const conceded = RULES.concedes[pos] ? -expectedHalfFloor(o.teamConcede * (mins / 90 / Math.max(pPlay, 1e-6))) * pPlay : 0;
  // 1 point per 3 saves: E[floor(S/3)] ≈ S/3 − 1/3 when playing (rounding loss).
  const savesAdj = pos === 1 ? Math.max(0, (n90 * o.saves90) / 3 - 0.33 * pStartPlay) : 0;
  const bonus = n90 * o.bonus90;
  const dc = pos === 1 ? 0 : o.pStart * o.dcPerStart * RULES.dcPoints;
  const cards = n90 * o.cards90;
  return appearance + attack + cs + conceded + savesAdj + bonus + dc + cards;
}

/** Expected points for a player across this gameweek's fixtures. */
export function projectPlayer(
  m: ModelState,
  playerId: number,
  fixtures: { opponent: number; home: boolean }[],
  availability: number,
): number {
  const p = m.info.get(playerId);
  if (!p) return 0;
  let total = 0;
  for (const f of fixtures) {
    const o = outlook(m, playerId, f, availability);
    if (o) total += expectedPoints(o, p.pos);
  }
  return total;
}
