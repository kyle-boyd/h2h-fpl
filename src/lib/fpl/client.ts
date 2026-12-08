// Server-only FPL fetcher. The browser never calls FPL directly.
import "server-only";
import { countFplCached, timeFplCall } from "../timing";

const BASE = "https://fantasy.premierleague.com/api";

export class FplError extends Error {
  constructor(
    message: string,
    public status: number,
    public path: string,
  ) {
    super(message);
  }
}

/** Seconds to cache each kind of call (Next data cache). */
export const TTL = {
  static: 3600,
  staticNearDeadline: 300,
  live: 30,
  fixtures: 30,
  picksLive: 300,
  picksFinished: 86400,
  league: 300,
} as const;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Fast-changing data (live points, fixtures, picks during the week, league)
 * bypasses Next's data cache: that cache is stale-while-revalidate, so the first
 * request after a quiet spell would get data from hours ago. Instead keep a
 * small per-server-instance memory cache that never serves past its expiry,
 * and shares one in-flight request between concurrent callers.
 * Long-lived data (>= 1 hour) still uses Next's cache.
 */
const MEMO_MAX_TTL = 3600;
const NOT_FOUND_TTL = 30; // "not public yet" can flip at the deadline
const memo = new Map<string, { expires: number; value: Promise<unknown | null> }>();

// Long-lived data (finished weeks, past picks) is in Next's data cache, which on Vercel is a network read of up to
// ~700 KB a time. Keep the most recent of those in memory as well.
const longMemo = new Map<string, { expires: number; value: Promise<unknown | null> }>();
const LONG_MEMO_MAX = 80;

export function fplGet(path: string, revalidate: number): Promise<unknown | null> {
  if (revalidate <= 0) return timeFplCall(() => fetchFpl(path, revalidate));
  if (revalidate >= MEMO_MAX_TTL) {
    const key = `${revalidate}:${path}`;
    const hit = longMemo.get(key);
    if (hit && hit.expires > Date.now()) {
      longMemo.delete(key); // re-insert: most recently used last
      longMemo.set(key, hit);
      countFplCached();
      return hit.value;
    }
    const value = timeFplCall(() => fetchFpl(path, revalidate));
    longMemo.set(key, { expires: Date.now() + revalidate * 1000, value });
    value.then((v) => { if (v === null) longMemo.delete(key); }, () => longMemo.delete(key));
    while (longMemo.size > LONG_MEMO_MAX) longMemo.delete(longMemo.keys().next().value!);
    return value;
  }
  const key = `${revalidate}:${path}`;
  const hit = memo.get(key);
  if (hit && hit.expires > Date.now()) {
    countFplCached();
    return hit.value;
  }
  const value = timeFplCall(() => fetchFpl(path, 0));
  memo.set(key, { expires: Date.now() + revalidate * 1000, value });
  value.then(
    (v) => {
      if (v === null) memo.set(key, { expires: Date.now() + NOT_FOUND_TTL * 1000, value });
    },
    () => memo.delete(key), // never cache failures
  );
  if (memo.size > 500) {
    for (const [k, e] of memo) if (e.expires <= Date.now()) memo.delete(k);
  }
  return value;
}

/**
 * GET a path from the FPL API (Next-cached for `revalidate` seconds if > 0).
 * Backs off on 429/403/5xx (max 3 tries). 404 is returned as null so callers
 * can treat "not public yet" (e.g. picks before the deadline) as a normal case.
 */
async function fetchFpl(path: string, revalidate: number): Promise<unknown | null> {
  let lastStatus = 0;
  for (let attempt = 0; attempt < 3; attempt++) {
    let res: Response;
    try {
      res = await fetch(`${BASE}${path}`, {
        headers: { "User-Agent": "Mozilla/5.0 (fpl-h2h-viewer)", Accept: "application/json" },
        ...(revalidate > 0 ? { next: { revalidate } } : { cache: "no-store" as const }),
      });
    } catch (e) {
      lastStatus = 0;
      console.error(`[fpl] network error ${path}`, e);
      await sleep(500 * 2 ** attempt);
      continue;
    }
    if (res.ok) {
      try {
        return await res.json();
      } catch {
        // FPL serves an HTML "The game is being updated" page during updates.
        throw new FplError("FPL returned something that is not data (the game may be updating).", 503, path);
      }
    }
    if (res.status === 404) return null;
    lastStatus = res.status;
    if (res.status === 429 || res.status === 403 || res.status >= 500) {
      console.warn(`[fpl] ${res.status} on ${path}, backing off`);
      await sleep(1000 * 2 ** attempt);
      continue;
    }
    break;
  }
  throw new FplError(`FPL request failed (${lastStatus || "network"})`, lastStatus, path);
}
