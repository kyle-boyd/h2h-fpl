// Provisional bonus from BPS. FPL rule: top 3 BPS in a fixture get 3/2/1, with
// ties sharing the higher award and the next player dropping a place
// (competition ranking: rank = 1 + players with strictly more BPS).
import type { Fixture } from "./parse";

export function bonusFromBps(bps: { playerId: number; value: number }[]): Map<number, number> {
  const out = new Map<number, number>();
  for (const p of bps) {
    const rank = 1 + bps.filter((q) => q.value > p.value).length;
    const pts = rank === 1 ? 3 : rank === 2 ? 2 : rank === 3 ? 1 : 0;
    if (pts > 0) out.set(p.playerId, pts);
  }
  return out;
}

/**
 * Provisional bonus per player, for fixtures that have started but where FPL
 * has not confirmed bonus yet. Keyed by player, then fixture (double gameweeks).
 */
export function provisionalBonus(fixtures: Fixture[]): Map<number, Map<number, number>> {
  const out = new Map<number, Map<number, number>>();
  for (const f of fixtures) {
    if (!f.started || f.bonus.length > 0 || f.bps.length === 0) continue;
    for (const [playerId, pts] of bonusFromBps(f.bps)) {
      if (!out.has(playerId)) out.set(playerId, new Map());
      out.get(playerId)!.set(f.id, pts);
    }
  }
  return out;
}
