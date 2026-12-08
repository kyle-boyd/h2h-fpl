import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";

/** Where one page request spent its time: for the ?timing=1 readout. */
export interface Timing {
  serverMs: number;
  fplMs: number; // wall time of the slowest-overlapping FPL calls is not summed: this is the total time spent waiting on FPL
  fplCalls: number; // went over the network
  fplCached: number; // answered from this server's memory
  cold: boolean; // first request this server instance has handled
  instanceAgeS: number;
  region: string;
  /** Time at the end of each step, from the start, in ms. */
  steps: [string, number][];
}

interface Acc { start: number; fplCalls: number; fplCached: number; spans: [number, number][]; steps: [string, number][] }
const als = new AsyncLocalStorage<Acc>();
const BOOT = Date.now();
let served = 0;

/** Note that a step of the page build has finished. */
export function mark(label: string) {
  const a = als.getStore();
  if (a) a.steps.push([label, Date.now() - a.start]);
}

export function countFplCached() {
  const a = als.getStore();
  if (a) a.fplCached++;
}
export async function timeFplCall<T>(run: () => Promise<T>): Promise<T> {
  const a = als.getStore();
  const t0 = Date.now();
  try {
    return await run();
  } finally {
    if (a) { a.fplCalls++; a.spans.push([t0, Date.now()]); }
  }
}

/** Run `fn` and report how long it took and how much of that was waiting on FPL (overlapping calls counted once). */
export async function withTiming<T>(fn: () => Promise<T>): Promise<[T, Timing]> {
  const acc: Acc = { start: Date.now(), fplCalls: 0, fplCached: 0, spans: [], steps: [] };
  const cold = served++ === 0;
  const out = await als.run(acc, fn);
  const spans = acc.spans.sort((x, y) => x[0] - y[0]);
  let fplMs = 0, end = 0;
  for (const [s, e] of spans) { if (e > end) { fplMs += e - Math.max(s, end); end = e; } }
  return [out, {
    serverMs: Date.now() - acc.start,
    fplMs,
    fplCalls: acc.fplCalls,
    fplCached: acc.fplCached,
    cold,
    instanceAgeS: Math.round((Date.now() - BOOT) / 1000),
    region: process.env.VERCEL_REGION ?? "local",
    steps: acc.steps,
  }];
}
