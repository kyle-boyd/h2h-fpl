// Pure scoring engine: picks + live points + fixtures -> true score.
// Simulates autosubs, captain/vice, chips and hits so the number works mid-week
// too, when FPL itself has not applied autosubs yet.

import type { Bootstrap, EntryPicks, ExplainStat, Fixture, LivePlayer, Position } from "./parse";

export type GameState =
  | "blank" // team has no fixture this gameweek (incl. postponed)
  | "notStarted"
  | "playing"
  | "done"; // all of the team's fixtures this gameweek have had the final whistle

export interface PlayerFixture {
  fixtureId: number;
  opponentShort: string;
  home: boolean;
  kickoff: string | null;
  state: "notStarted" | "playing" | "done";
}

export interface ScoredPick {
  playerId: number;
  name: string;
  teamShort: string;
  position: Position;
  slot: number;
  /** Counts toward the score (starter not subbed off, sub that came on, or any player under Bench Boost). */
  counts: boolean;
  role: "starter" | "bench" | "subIn" | "subOut";
  /** Effective multiplier after autosubs/captaincy (0 if not counting). */
  multiplier: number;
  points: number; // raw points for the player
  contribution: number; // points * multiplier
  minutes: number;
  isCaptain: boolean; // captaincy that actually scores (vice if captain did not play)
  isViceCaptain: boolean;
  pickedCaptain: boolean;
  pickedVice: boolean;
  state: GameState;
  fixtures: PlayerFixture[];
  explain: ExplainStat[];
  /** Waiting on a bench player whose game has not finished yet. */
  subPending: boolean;
  /** Bonus from live BPS not yet confirmed by FPL (included in points). */
  provisionalBonus: number;
}

export interface ScoredTeam {
  picks: ScoredPick[];
  chip: string | null;
  transferCost: number;
  grossPoints: number; // before hits
  netPoints: number; // after hits: the H2H score
  benchPoints: number; // points left on the bench (0 under Bench Boost)
  autoSubs: { in: number; out: number }[];
  captainNote: string | null;
  /** Counting players whose game has not started / is in progress. */
  toPlay: number;
  playing: number;
  /** Comparison with FPL's own total, when FPL has one. */
  official: { points: number; matches: boolean; diff: number } | null;
}

const POS_SHORT: Record<Position, string> = { 1: "GKP", 2: "DEF", 3: "MID", 4: "FWD" };
export const positionShort = (p: Position) => POS_SHORT[p] ?? "?";

export function teamFixtures(teamId: number, fixtures: Fixture[]): Fixture[] {
  return fixtures.filter((f) => f.homeTeam === teamId || f.awayTeam === teamId);
}

export function fixtureState(f: Fixture): "notStarted" | "playing" | "done" {
  if (f.finishedProvisional || f.finished) return "done";
  if (f.started) return "playing";
  return "notStarted";
}

function gameState(fx: Fixture[]): GameState {
  if (fx.length === 0) return "blank";
  const states = fx.map(fixtureState);
  if (states.every((s) => s === "done")) return "done";
  if (states.some((s) => s === "playing")) return "playing";
  if (states.some((s) => s === "done")) return "playing"; // double GW between games
  return "notStarted";
}

export function scoreTeam(
  entry: EntryPicks,
  live: Map<number, LivePlayer>,
  gwFixtures: Fixture[],
  boot: Bootstrap,
  provBonus: Map<number, Map<number, number>> = new Map(),
): ScoredTeam {
  const chip = entry.activeChip;
  const benchBoost = chip === "bboost";
  const captainMult = chip === "3xc" ? 3 : 2;

  const rows: ScoredPick[] = entry.picks.map((p) => {
    const pl = boot.players.get(p.playerId);
    const teamId = pl?.teamId ?? -1;
    const fx = teamFixtures(teamId, gwFixtures);
    const lv = live.get(p.playerId);
    // Bonus we compute from BPS (FPL hasn't put any in yet) is added to points.
    const prov = [...(provBonus.get(p.playerId)?.values() ?? [])].reduce((a, b) => a + b, 0);
    // Bonus FPL already includes live, for a fixture it hasn't marked finished, is
    // provisional too: it is in the points but can still change.
    const unconfirmed = new Set(fx.filter((f) => !f.finished).map((f) => f.id));
    let liveProv = 0;
    const explain = (lv?.explain ?? []).flatMap((x) =>
      x.stats.map((s) => {
        if (s.identifier === "bonus" && unconfirmed.has(x.fixtureId)) {
          liveProv += s.points;
          return { ...s, identifier: "bonus_provisional" };
        }
        return s;
      }),
    );
    if (prov > 0) explain.push({ identifier: "bonus_provisional", points: prov, value: prov });
    return {
      playerId: p.playerId,
      name: pl?.webName ?? `Player ${p.playerId}`,
      teamShort: boot.teams.get(teamId)?.shortName ?? "?",
      position: (pl?.position ?? 3) as Position,
      slot: p.slot,
      counts: benchBoost || p.slot <= 11,
      role: p.slot <= 11 ? "starter" : "bench",
      multiplier: 0,
      points: (lv?.totalPoints ?? 0) + prov,
      contribution: 0,
      minutes: lv?.minutes ?? 0,
      isCaptain: false,
      isViceCaptain: p.isViceCaptain,
      pickedCaptain: p.isCaptain,
      pickedVice: p.isViceCaptain,
      state: gameState(fx),
      fixtures: fx.map((f) => {
        const home = f.homeTeam === teamId;
        return {
          fixtureId: f.id,
          opponentShort: boot.teams.get(home ? f.awayTeam : f.homeTeam)?.shortName ?? "?",
          home,
          kickoff: f.kickoff,
          state: fixtureState(f),
        };
      }),
      explain,
      subPending: false,
      provisionalBonus: prov + liveProv,
    };
  });

  /** A player who certainly will not play: game(s) over or no game, and 0 minutes. */
  const didNotPlay = (r: ScoredPick) => r.minutes === 0 && (r.state === "done" || r.state === "blank");
  const mayStillPlay = (r: ScoredPick) => r.minutes === 0 && (r.state === "notStarted" || r.state === "playing");

  const autoSubs: { in: number; out: number }[] = [];

  if (!benchBoost) {
    const xi = rows.filter((r) => r.slot <= 11);
    const bench = rows.filter((r) => r.slot >= 12).sort((a, b) => a.slot - b.slot);
    const used = new Set<number>();

    const formationOk = (out: ScoredPick, inn: ScoredPick) => {
      const counts: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0 };
      // Count everyone currently on the pitch, including earlier subs.
      for (const r of rows) if (r.counts && r !== out) counts[r.position]++;
      counts[inn.position]++;
      if (counts[1] !== 1) return false; // exactly one keeper
      return ([2, 3, 4] as Position[]).every((p) => counts[p] >= boot.minPlay[p]);
    };

    for (const starter of xi) {
      if (!didNotPlay(starter)) continue;
      for (const cand of bench) {
        if (used.has(cand.playerId)) continue;
        // Keepers only swap with keepers.
        if ((starter.position === 1) !== (cand.position === 1)) continue;
        if (!formationOk(starter, cand)) continue;
        if (mayStillPlay(cand)) {
          // FPL waits for this bench player before trying the next one.
          starter.subPending = true;
          break;
        }
        if (cand.minutes > 0) {
          starter.counts = false;
          starter.role = "subOut";
          cand.counts = true;
          cand.role = "subIn";
          used.add(cand.playerId);
          autoSubs.push({ in: cand.playerId, out: starter.playerId });
          break;
        }
      }
    }
  }

  // Once FPL has processed autosubs (end of gameweek) the picks it returns are
  // already swapped: the sub sits in the XI and the starter on the bench. Our
  // simulation then finds nothing to do, so label the official subs instead.
  for (const s of entry.officialAutoSubs) {
    if (autoSubs.some((a) => a.in === s.in && a.out === s.out)) continue;
    const inn = rows.find((r) => r.playerId === s.in);
    const out = rows.find((r) => r.playerId === s.out);
    if (inn) inn.role = "subIn";
    if (out) out.role = "subOut";
    autoSubs.push(s);
  }

  // Captaincy: armband passes to vice if captain certainly did not play.
  const cap = rows.find((r) => r.pickedCaptain);
  const vice = rows.find((r) => r.pickedVice);
  let captainNote: string | null = null;
  let scoringCaptain: ScoredPick | undefined = cap;
  if (cap && didNotPlay(cap)) {
    if (vice && !didNotPlay(vice) && vice.counts) {
      scoringCaptain = vice;
      captainNote = `${cap.name} did not play, so vice captain ${vice.name} gets the armband.`;
    } else {
      scoringCaptain = undefined;
      captainNote = `${cap.name} and vice captain ${vice?.name ?? "?"} both did not play. No captain points.`;
    }
  }

  for (const r of rows) {
    r.isCaptain = r === scoringCaptain;
    r.multiplier = r.counts ? (r.isCaptain ? captainMult : 1) : 0;
    r.contribution = r.points * r.multiplier;
  }

  const grossPoints = rows.reduce((s, r) => s + r.contribution, 0);
  const benchPoints = benchBoost
    ? 0
    : rows.filter((r) => !r.counts).reduce((s, r) => s + r.points, 0);
  const counting = rows.filter((r) => r.counts || r.subPending);
  // Official total excludes provisional bonus, so only compare when there is none.
  const anyProv = rows.some((r) => r.counts && r.provisionalBonus > 0);
  const official =
    entry.officialPoints !== null && !anyProv
      ? {
          points: entry.officialPoints,
          diff: grossPoints - entry.officialPoints,
          matches: grossPoints === entry.officialPoints,
        }
      : null;

  return {
    picks: rows,
    chip,
    transferCost: entry.transferCost,
    grossPoints,
    netPoints: grossPoints - entry.transferCost,
    benchPoints,
    autoSubs,
    captainNote,
    toPlay: counting.filter((r) => r.state === "notStarted").length,
    playing: counting.filter((r) => r.state === "playing").length,
    official,
  };
}

export interface MatchupGroups {
  shared: { mine: ScoredPick; theirs: ScoredPick; net: number }[];
  onlyMine: ScoredPick[];
  onlyTheirs: ScoredPick[];
}

/**
 * Split the counting players into shared vs differentials. A shared player is
 * only a wash if the multiplier is the same: captaining a shared player is a swing.
 */
export function groupMatchup(me: ScoredTeam, them: ScoredTeam): MatchupGroups {
  const mineCounting = me.picks.filter((p) => p.counts);
  const theirsCounting = new Map(them.picks.filter((p) => p.counts).map((p) => [p.playerId, p]));
  const shared: MatchupGroups["shared"] = [];
  const onlyMine: ScoredPick[] = [];
  for (const p of mineCounting) {
    const t = theirsCounting.get(p.playerId);
    if (t) {
      shared.push({ mine: p, theirs: t, net: p.contribution - t.contribution });
      theirsCounting.delete(p.playerId);
    } else onlyMine.push(p);
  }
  const onlyTheirs = [...theirsCounting.values()];
  const byPos = (a: ScoredPick, b: ScoredPick) => a.position - b.position || b.contribution - a.contribution;
  shared.sort((a, b) => Math.abs(b.net) - Math.abs(a.net) || byPos(a.mine, b.mine));
  return { shared, onlyMine: onlyMine.sort(byPos), onlyTheirs: onlyTheirs.sort(byPos) };
}
