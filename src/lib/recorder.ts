import "server-only";
import { fplGet } from "./fpl/client";
import { parseFixtures, parseLive } from "./fpl/parse";
import { diffTick, type LogEntry, type State } from "./recording";
import { getStore } from "./store";

/**
 * Live recorder. Called on a timer (cron-job.org) during a gameweek, it saves what changed in FPL's live
 * data since the last call, so the timeline can later replay the week at the moments points arrived.
 *
 * Saved per gameweek:
 *   rec:v1:gw:{gw}:state  the last seen state, for diffing (overwritten each call)
 *   rec:v1:gw:{gw}:log    one JSON entry per call that saw a change
 * To keep it small, a player's minutes are not saved every call: only when they come on or go off (or their
 * other stats change). While on the pitch their minutes follow the match clock, which is saved every call.
 */

const PREFIX = "rec:v1:gw:";

export interface TickResult {
  gw: number | null;
  status: string;
  changes?: { fixtures: number; players: number };
  store: string;
}

export async function recordTick(gw: number, now = Date.now()): Promise<TickResult> {
  const store = getStore();
  const base = { gw, store: store.kind };
  const fixtures = parseFixtures(await fplGet(`/fixtures/?event=${gw}`, 0));
  if (!fixtures.some((f) => f.started)) return { ...base, status: "idle: no match has started yet" };

  const stateKey = `${PREFIX}${gw}:state`;
  const raw = await store.get(stateKey);
  const prev: State = raw ? JSON.parse(raw) : { v: 1, f: {}, p: {}, last: 0 };
  if (prev.done) return { ...base, status: "done: every match is finished and recorded" };

  const live = parseLive(await fplGet(`/event/${gw}/live/`, 0));
  const { next, entry } = diffTick(prev, fixtures, live, now);
  if (entry.f.length || entry.p.length) await store.rpush(`${PREFIX}${gw}:log`, JSON.stringify(entry));
  await store.set(stateKey, JSON.stringify(next));
  return {
    ...base,
    status: next.done ? "recorded; gameweek finished" : "recorded",
    changes: { fixtures: entry.f.length, players: entry.p.length },
  };
}

export async function loadRecording(gw: number): Promise<LogEntry[]> {
  try {
    return (await getStore().lrange(`${PREFIX}${gw}:log`)).map((s) => JSON.parse(s) as LogEntry);
  } catch (e) {
    console.error("[recorder] load failed", e);
    return [];
  }
}

export async function recordingSummary(gw: number) {
  const store = getStore();
  const log = await loadRecording(gw);
  const raw = await store.get(`${PREFIX}${gw}:state`);
  const state: State | null = raw ? JSON.parse(raw) : null;
  return {
    gw,
    store: store.kind,
    entries: log.length,
    first: log[0] ? new Date(log[0].t * 1000).toISOString() : null,
    lastChange: log.length ? new Date(log[log.length - 1].t * 1000).toISOString() : null,
    lastCall: state ? new Date(state.last * 1000).toISOString() : null,
    finished: state?.done ?? false,
  };
}

export { Replayer, type LogEntry } from "./recording";
