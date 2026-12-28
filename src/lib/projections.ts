import "server-only";
import { unstable_cache } from "next/cache";
import { fplGet, TTL } from "./fpl/client";
import { buildModel, expectedPoints, outlook, type GwInput, type GwStat, type ModelState, type Pos } from "./fpl/model";
import { parseFixtures, parseLive, type Bootstrap, type Fixture, type GameEvent, type LivePlayer } from "./fpl/parse";
import { availability, type PlayerProj } from "./fpl/project";
import type { ScoredTeam } from "./fpl/score";
import { fixtureState } from "./fpl/score";
import type { BonusRace, Remaining, SimTeam } from "./fpl/sim";
import { bonusFromBps } from "./fpl/bonus";

type GwInputJson = { gw: number; stats: [number, GwStat][]; fixtures: GwInput["fixtures"] };

/** One finished gameweek's model inputs. Immutable, cached a day. */
const loadGwInput = (gw: number) =>
  unstable_cache(
    async (): Promise<GwInputJson> => {
      const [liveRaw, fxRaw] = await Promise.all([fplGet(`/event/${gw}/live/`, 0), fplGet(`/fixtures/?event=${gw}`, 0)]);
      const stats: [number, GwStat][] = [];
      if (liveRaw)
        for (const p of parseLive(liveRaw).values()) {
          stats.push([
            p.id,
            {
              minutes: p.minutes,
              starts: p.starts,
              goals: p.goals,
              assists: p.assists,
              xg: p.xg,
              xa: p.xa,
              saves: p.saves,
              bonus: p.bonus,
              dcHit: p.explain.filter((x) => x.stats.some((s) => s.identifier === "defensive_contribution" && s.points > 0)).length,
              yellow: p.yellow,
              red: p.red,
              points: p.totalPoints,
              fixtures: p.explain.length,
            },
          ]);
        }
      const fixtures = fxRaw
        ? parseFixtures(fxRaw).map((f) => ({ home: f.homeTeam, away: f.awayTeam, homeGoals: f.homeScore, awayGoals: f.awayScore }))
        : [];
      return { gw, stats, fixtures };
    },
    ["fpl-gw-input-v1", String(gw)],
    { revalidate: TTL.picksFinished },
  )();

// Building the model is cheap but not free; keep one per set of gameweeks per server instance.
const modelMemo = new Map<string, Promise<ModelState>>();

/** Model built from every finished gameweek before `gw`. */
export function loadModel(gw: number, events: GameEvent[], boot: Bootstrap): Promise<{ model: ModelState; gws: number[] }> {
  const gws = events.filter((e) => e.finished && e.id < gw).map((e) => e.id);
  const key = `${gws.join(",")}|${boot.players.size}`;
  if (!modelMemo.has(key)) {
    const p = (async () => {
      const inputs = await Promise.all(gws.map(loadGwInput));
      const history: GwInput[] = inputs.map((x) => ({ gw: x.gw, stats: new Map(x.stats), fixtures: x.fixtures }));
      const players = [...boot.players.values()].map((p) => ({ id: p.id, team: p.teamId, pos: p.position as Pos, cost: p.nowCost }));
      return buildModel(history, players);
    })();
    p.catch(() => modelMemo.delete(key));
    modelMemo.set(key, p);
    if (modelMemo.size > 8) modelMemo.delete(modelMemo.keys().next().value!);
  }
  return modelMemo.get(key)!.then((model) => ({ model, gws }));
}

const r3 = (x: number) => Math.round(x * 1000) / 1000;

/**
 * `live` (live mode): this week's live data. A player who has already played in a fixture was available for it,
 * whatever FPL's flag says now: a flag raised during the week (a suspension, a knock) must not rewrite how the
 * earlier points on the timeline looked.
 */
export function playerProjections(
  boot: Bootstrap, model: ModelState, fixtures: Fixture[], mode: "prep" | "live" | "review", live?: Map<number, LivePlayer> | null,
): PlayerProj[] {
  const out: PlayerProj[] = [];
  for (const p of boot.players.values()) {
    // Review: today's injury flags say nothing about a past week, so assume available
    // (the minutes model already reflects who was starting then).
    const avail = mode === "review" ? 1 : availability(p.status, mode === "prep" ? p.chanceNextRound : p.chanceThisRound);
    const fx = fixtures.filter((f) => f.homeTeam === p.teamId || f.awayTeam === p.teamId);
    let proj = 0;
    const outlooks: PlayerProj["outlooks"] = [];
    const playedIn = new Set((live?.get(p.id)?.explain ?? []).filter((x) => x.stats.some((s) => s.identifier === "minutes" && s.value > 0)).map((x) => x.fixtureId));
    for (const f of fx) {
      const home = f.homeTeam === p.teamId;
      const o = outlook(model, p.id, { opponent: home ? f.awayTeam : f.homeTeam, home }, playedIn.has(f.id) ? 1 : avail);
      if (!o) continue;
      proj += expectedPoints(o, p.position as Pos);
      outlooks.push({
        fixtureId: f.id,
        key: `${f.id}:${p.teamId}`,
        o: Object.fromEntries(Object.entries(o).map(([k, v]) => [k, r3(v)])) as unknown as typeof o,
      });
    }
    out.push({
      id: p.id,
      name: p.webName,
      teamShort: boot.teams.get(p.teamId)?.shortName ?? "?",
      position: p.position,
      cost: p.nowCost,
      form: p.form,
      fixtures: fx.map((f) => {
        const home = f.homeTeam === p.teamId;
        return {
          opp: boot.teams.get(home ? f.awayTeam : f.homeTeam)?.shortName ?? "?",
          home,
          difficulty: home ? f.homeDifficulty : f.awayDifficulty,
        };
      }),
      availability: avail,
      news: p.news,
      proj: Math.round(proj * 10) / 10,
      outlooks,
    });
  }
  return out;
}

/** Match clock per fixture: the most minutes any player has in it (FPL's fixture minute can stall). */
export function matchClock(live: Map<number, LivePlayer>): Map<number, number> {
  const clock = new Map<number, number>();
  for (const p of live.values())
    for (const x of p.explain) {
      const m = x.stats.find((s) => s.identifier === "minutes")?.value ?? 0;
      clock.set(x.fixtureId, Math.max(clock.get(x.fixtureId) ?? 0, m));
    }
  return clock;
}

/** A player's place in a live fixture's BPS race: the bonus counted now, and the leading others. */
function bonusRace(playerId: number, f: Fixture, clock: number, live: Map<number, LivePlayer>, boot: Bootstrap): BonusRace | undefined {
  if (!f.bps.length) return undefined;
  const awarded = f.bonus.length ? new Map(f.bonus.map((b) => [b.playerId, b.value])) : bonusFromBps(f.bps);
  const teamOf = (id: number) => boot.players.get(id)?.teamId;
  const myTeam = teamOf(playerId);
  const onPitch = (id: number) => {
    const lv = live.get(id);
    const m = lv?.explain.find((x) => x.fixtureId === f.id)?.stats.find((s) => s.identifier === "minutes")?.value ?? 0;
    return m > 0 && !((lv?.starts ?? 0) > 0 && m < clock - 2);
  };
  const others = f.bps.filter((b) => b.playerId !== playerId).sort((a, b) => b.value - a.value);
  const top = others.slice(0, 8);
  const rest = (same: boolean) => others.slice(8).find((b) => (teamOf(b.playerId) === myTeam) === same)?.value ?? 0;
  return {
    now: awarded.get(playerId) ?? 0,
    bps: f.bps.find((b) => b.playerId === playerId)?.value ?? 0,
    rivals: [
      ...top.map((b) => ({ bps: b.value, pos: (boot.players.get(b.playerId)?.position ?? 3) as Pos, sameTeam: teamOf(b.playerId) === myTeam, onPitch: onPitch(b.playerId) })),
      { bps: rest(true), pos: 3 as Pos, sameTeam: true, onPitch: true, rest: true },
      { bps: rest(false), pos: 3 as Pos, sameTeam: false, onPitch: true, rest: true },
    ],
  };
}

/**
 * Live: turn a scored team into a simulation input, using the game state of
 * each fixture (time left, score) and of each player (on the pitch, subbed off, unused).
 */
export function liveSimTeam(
  team: ScoredTeam,
  projById: Map<number, PlayerProj>,
  fixtures: Fixture[],
  live: Map<number, LivePlayer>,
  boot: Bootstrap,
): SimTeam {
  const fxById = new Map(fixtures.map((f) => [f.id, f]));
  const clock = matchClock(live);
  const ordered = [...team.picks].sort((a, b) => a.slot - b.slot);
  return {
    players: ordered.map((p) => {
      const pp = projById.get(p.playerId);
      const lv = live.get(p.playerId);
      const teamId = boot.players.get(p.playerId)?.teamId ?? -1;
      const remaining: Remaining[] = [];
      for (const ol of pp?.outlooks ?? []) {
        const f = fxById.get(ol.fixtureId);
        if (!f) continue;
        const state = fixtureState(f);
        if (state === "done") continue;
        if (state === "notStarted") {
          remaining.push({ kind: "full", key: ol.key, o: ol.o });
          continue;
        }
        const t = clock.get(f.id) ?? f.minutes;
        const minsInFixture = lv?.explain.find((x) => x.fixtureId === f.id)?.stats.find((s) => s.identifier === "minutes")?.value ?? 0;
        const status =
          minsInFixture === 0 ? "unused" : (lv?.starts ?? 0) > 0 && minsInFixture < t - 2 ? "subbedOff" : "onPitch";
        const home = f.homeTeam === teamId;
        remaining.push({
          kind: "partial",
          key: ol.key,
          o: ol.o,
          remFrac: Math.max(0, 94 - t) / 90, // ~4 minutes of stoppage time
          status,
          minutesNow: minsInFixture,
          concededNow: (home ? f.awayScore : f.homeScore) ?? 0,
          dcNow: lv?.dcCount ?? 0,
          dcDone: p.explain.some((s) => s.identifier === "defensive_contribution" && s.points > 0),
          savesNow: lv?.saves ?? 0,
          bonus: bonusRace(p.playerId, f, t, live, boot),
        });
      }
      return { id: p.playerId, pos: p.position, current: p.points, playedAlready: p.minutes > 0, remaining };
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
 * Review: the team as it stood at the deadline, as a simulation input with every
 * fixture still to play. FPL returns finished-week picks with autosubs already
 * swapped in, so swap them back to the original slots first.
 */
export function kickoffSimTeam(team: ScoredTeam, projById: Map<number, PlayerProj>, boot: Bootstrap): SimTeam {
  const slot = new Map(team.picks.map((p) => [p.playerId, p.slot]));
  for (const s of team.autoSubs) {
    const a = slot.get(s.in), b = slot.get(s.out);
    if (a !== undefined && b !== undefined && a < b) {
      slot.set(s.in, b);
      slot.set(s.out, a);
    }
  }
  const ordered = [...team.picks].sort((x, y) => slot.get(x.playerId)! - slot.get(y.playerId)!);
  return {
    players: ordered.map((p) => ({
      id: p.playerId,
      pos: p.position,
      current: 0,
      playedAlready: false,
      remaining: (projById.get(p.playerId)?.outlooks ?? []).map((ol) => ({ kind: "full" as const, key: ol.key, o: ol.o })),
    })),
    captainId: team.picks.find((p) => p.pickedCaptain)?.playerId ?? null,
    viceId: team.picks.find((p) => p.pickedVice)?.playerId ?? null,
    captainMult: team.chip === "3xc" ? 3 : 2,
    benchBoost: team.chip === "bboost",
    hits: team.transferCost,
    minPlay: boot.minPlay,
  };
}
