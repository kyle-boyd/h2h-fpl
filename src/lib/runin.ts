import "server-only";
import { fplGet, TTL } from "./fpl/client";
import { parseMatches, type H2HMatch } from "./fpl/parse";

/** Weeks of recent scores used to judge how strong a team is now. */
export const RECENT_WEEKS = 6;

export type Difficulty = "easier" | "even" | "harder";

export interface RunInGame {
  gw: number;
  oppId: number | null;
  oppName: string;
  oppManager: string;
  /** Opponent's league position now. */
  oppRank: number | null;
  /** Opponent's average over their last RECENT_WEEKS scores. */
  oppAvg: number | null;
  /** Rough chance of beating them, from both teams' recent scores; null when there is too little to go on. */
  chance: number | null;
  difficulty: Difficulty | null;
}

export interface RunIn {
  games: RunInGame[];
  /** Your own average over the same weeks. */
  myAvg: number | null;
  /** Sum of the chances: wins to expect over these games on recent form. */
  expectedWins: number | null;
  weeks: number;
}

/** One team's whole season of head to head fixtures, past and future, in one request. */
export async function loadSchedule(leagueId: number, entryId: number): Promise<H2HMatch[]> {
  const raw = await fplGet(`/leagues-h2h-matches/league/${leagueId}/?page=1&entry=${entryId}`, TTL.league);
  return raw ? parseMatches(raw).matches.sort((a, b) => a.event - b.event) : [];
}

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const variance = (xs: number[]) => {
  const m = mean(xs);
  return xs.reduce((a, b) => a + (b - m) ** 2, 0) / Math.max(1, xs.length - 1);
};

/** Standard normal CDF (Abramowitz and Stegun 7.1.26, error under 1e-7). */
function phi(z: number) {
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * x);
  const erf = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
  return z >= 0 ? (1 + erf) / 2 : (1 - erf) / 2;
}

/**
 * Remaining head to head games for one team, with how hard each opponent looks on recent form.
 *
 * Strength is each team's average over its last few scores, pulled toward the league average by how much of the
 * spread between teams six weeks of noisy scores can really show. A game's chance then treats both scores as
 * normal with the league's week-to-week spread. It is a guide: it knows nothing about chips, transfers or fixtures.
 */
export function runIn(
  entryId: number,
  schedule: H2HMatch[],
  fromGw: number,
  recent: Map<number, number[]>,
  ranks: Map<number, number>,
): RunIn {
  const teams = [...recent.entries()].filter(([, s]) => s.length >= 3);
  const all = teams.flatMap(([, s]) => s);
  let strength = new Map<number, number>();
  let spread = 0;
  if (teams.length >= 2 && all.length >= 6) {
    spread = Math.sqrt(variance(all));
    const grand = mean(all);
    const means = teams.map(([, s]) => mean(s));
    const noise = teams.map(([, s]) => spread ** 2 / s.length);
    const between = Math.max(0, variance(means) - mean(noise));
    strength = new Map(teams.map(([id], i) => [id, grand + (between / (between + noise[i] || 1)) * (means[i] - grand)]));
  }
  const avg = (id: number | null) => {
    const s = id !== null ? recent.get(id) : undefined;
    return s && s.length ? Math.round(mean(s)) : null;
  };
  const mine = strength.get(entryId);
  const games: RunInGame[] = schedule
    .filter((m) => m.event >= fromGw && (m.entry1.id === entryId || m.entry2.id === entryId))
    .map((m) => {
      const opp = m.entry1.id === entryId ? m.entry2 : m.entry1;
      const theirs = opp.id !== null ? strength.get(opp.id) : undefined;
      const chance = mine !== undefined && theirs !== undefined && spread > 0 ? phi((mine - theirs) / (spread * Math.SQRT2)) : null;
      return {
        gw: m.event,
        oppId: opp.id,
        oppName: opp.name,
        oppManager: opp.player,
        oppRank: opp.id !== null ? ranks.get(opp.id) ?? null : null,
        oppAvg: avg(opp.id),
        chance,
        difficulty: chance === null ? null : chance >= 0.58 ? "easier" : chance <= 0.42 ? "harder" : "even",
      };
    });
  const known = games.filter((g) => g.chance !== null);
  return {
    games,
    myAvg: avg(entryId),
    expectedWins: known.length ? known.reduce((a, g) => a + g.chance!, 0) : null,
    weeks: Math.max(0, ...[...recent.values()].map((s) => s.length)),
  };
}
