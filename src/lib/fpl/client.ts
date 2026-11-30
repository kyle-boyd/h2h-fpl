// Server-only FPL fetcher. The browser never calls FPL directly.
import "server-only";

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
  live: 60,
  fixtures: 60,
  picksLive: 300,
  picksFinished: 86400,
  league: 300,
} as const;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * GET a path from the FPL API, cached for `revalidate` seconds.
 * Backs off on 429/403/5xx (max 3 tries). 404 is returned as null so callers
 * can treat "not public yet" (e.g. picks before the deadline) as a normal case.
 */
export async function fplGet(path: string, revalidate: number): Promise<unknown | null> {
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
