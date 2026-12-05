// Review mode: what decided a finished matchup. Pure module.

import type { MatchupGroups, ScoredPick, ScoredTeam } from "./fpl/score";
import { voice, type Voice } from "./voice";

const FIRST = voice();

export interface Factor {
  kind: "captain" | "player" | "autosubs" | "hits" | "benchBoost";
  /** Points this factor was worth to you (+) or to them (−). */
  value: number;
  text: string;
}

const captain = (t: ScoredTeam) => t.picks.find((p) => p.isCaptain && p.counts);

/** Every separate thing that moved the gap, signed for you. Overlaps are allowed (a sub can also be a differential). */
export function factors(me: ScoredTeam, them: ScoredTeam, g: MatchupGroups, v: Voice = FIRST): Factor[] {
  const out: Factor[] = [];

  // Captain call: what each armband brought in total (same captain both sides cancels out).
  const mc = captain(me);
  const tc = captain(them);
  const capVal = (mc?.contribution ?? 0) - (tc?.contribution ?? 0);
  if (capVal !== 0 && mc?.playerId !== tc?.playerId) {
    const desc = (p: ScoredPick | undefined, who: string) =>
      p ? `${who} ${p.name} ${p.points}×${p.multiplier}` : `${who} captain did not play`;
    out.push({ kind: "captain", value: capVal, text: `Captain call: ${desc(mc, v.poss("me"))} vs ${desc(tc, v.poss("them"))}` });
  }

  // Differentials, captain multiplier included.
  const cap = (p: ScoredPick) => (p.isCaptain ? ` (C ×${p.multiplier})` : "");
  for (const p of g.onlyMine) if (p.counts && p.contribution) out.push({ kind: "player", value: p.contribution, text: `${p.name}${cap(p)}, only in ${v.poss("me")} team` });
  for (const p of g.onlyTheirs) if (p.counts && p.contribution) out.push({ kind: "player", value: -p.contribution, text: `${p.name}${cap(p)}, only in ${v.poss("them")} team` });
  // Shared player with a different multiplier (e.g. one side captained him).
  for (const x of g.shared) if (x.net) out.push({ kind: "player", value: x.net, text: `${x.mine.name}, shared but captained by ${v.obj(x.net > 0 ? "me" : "them")}` });

  const subPts = (t: ScoredTeam) => t.picks.filter((p) => p.role === "subIn").reduce((s, p) => s + p.points, 0);
  const subVal = subPts(me) - subPts(them);
  if (subVal !== 0) out.push({ kind: "autosubs", value: subVal, text: `Autosubs: ${v.own("me")} brought ${subPts(me)}, ${v.own("them")} ${subPts(them)}` });

  const hitVal = them.transferCost - me.transferCost;
  if (hitVal !== 0) out.push({ kind: "hits", value: hitVal, text: `Hits: ${v.obj("me")} −${me.transferCost}, ${v.obj("them")} −${them.transferCost}` });

  const bb = (t: ScoredTeam) => (t.chip === "bboost" ? t.picks.filter((p) => p.slot > 11).reduce((s, p) => s + p.points, 0) : 0);
  const bbVal = bb(me) - bb(them);
  if (bbVal !== 0) out.push({ kind: "benchBoost", value: bbVal, text: `Bench Boost: ${v.poss(bbVal > 0 ? "me" : "them")} bench scored ${Math.abs(bbVal)}` });

  return out;
}

/** One line: the biggest factor in the winner's favour, and whether it alone flipped the result. */
export function decider(me: ScoredTeam, them: ScoredTeam, g: MatchupGroups, v: Voice = FIRST): { line: string; factor: Factor | null } {
  const diff = me.netPoints - them.netPoints;
  const fs = factors(me, them, g, v);
  if (fs.length === 0) return { line: "Nothing separated the teams.", factor: null };
  const dir = Math.sign(diff);
  const best = dir === 0
    ? [...fs].sort((a, b) => Math.abs(b.value) - Math.abs(a.value))[0]
    : [...fs].sort((a, b) => b.value * dir - a.value * dir)[0];
  const worth = `worth ${Math.abs(best.value)} to ${v.obj(best.value > 0 ? "me" : "them")}`;
  if (dir === 0) return { line: `Level. Biggest swing: ${best.text} (${worth}).`, factor: best };
  if (best.value * dir <= 0) return { line: `No single thing decided it; it was spread across the team.`, factor: null };
  const flipped = Math.abs(best.value) >= Math.abs(diff);
  const winner = v.Does(dir > 0 ? "me" : "them", "won", "won");
  return {
    line: flipped
      ? `${best.text} (${worth}). ${winner} by ${Math.abs(diff)}, so without it the result flips${Math.abs(best.value) === Math.abs(diff) ? " to a draw" : ""}.`
      : `${best.text} (${worth}) was the biggest factor. ${winner} by ${Math.abs(diff)}.`,
    factor: best,
  };
}

/** Best and worst counting players for a side, by points scored (captain multiplier included). */
export function bestWorst(t: ScoredTeam): { best: ScoredPick[]; worst: ScoredPick[] } {
  const counting = t.picks.filter((p) => p.counts).sort((a, b) => b.contribution - a.contribution);
  return { best: counting.slice(0, 2), worst: counting.slice(-2).reverse() };
}

/** How your score ranks against every team in the league that week ("all-play"). */
export function allPlay(score: number, others: number[]) {
  let beat = 0, drew = 0;
  for (const o of others) {
    if (score > o) beat++;
    else if (score === o) drew++;
  }
  return { beat, drew, lost: others.length - beat - drew, of: others.length };
}

/** Plain-words label for how expected a result was, from the win chance at the deadline. */
export function luckWord(p: number, diff: number, v: Voice = FIRST): string {
  const were = v.does("me", "were", "was");
  if (diff === 0) return p > 0.65 ? `A draw ${were} expected to win` : p < 0.35 ? `A draw ${were} expected to lose` : "A draw in a close call";
  if (v.spectator) {
    // Neutral: describe it from the winner's side.
    const w = diff > 0 ? "me" : "them";
    const pw = diff > 0 ? p : 1 - p;
    return pw < 0.35 ? `Lucky win for ${v.obj(w)}` : pw < 0.65 ? `${v.Does(w, "won", "won")} a coin flip` : `Expected win for ${v.obj(w)}`;
  }
  if (diff > 0) return p < 0.35 ? "Lucky win" : p < 0.65 ? "Won a coin flip" : "Expected win";
  return p > 0.65 ? "Unlucky loss" : p > 0.35 ? "Lost a coin flip" : "Expected loss";
}

/** One-line written summary of a finished matchup, built only from numbers we can check. */
export function summaryLine(me: ScoredTeam, them: ScoredTeam, g: MatchupGroups, kickoffWin: number | null, v: Voice = FIRST): { kicker: string; text: string } {
  const diff = me.netPoints - them.netPoints;
  const { line } = decider(me, them, g, v);
  const result = diff === 0 ? "Draw" : v.spectator ? v.Does(diff > 0 ? "me" : "them", "won", "won") : diff > 0 ? "You won" : "You lost";
  if (kickoffWin === null) return { kicker: result, text: line };
  const pct = Math.round(kickoffWin * 100);
  return {
    kicker: `${luckWord(kickoffWin, diff, v)} · ${v.spectator ? `${pct}% for ${v.obj("me")} at the deadline` : `${pct}% to win at the deadline`}`,
    text: line,
  };
}
