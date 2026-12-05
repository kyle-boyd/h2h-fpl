export type ModeParam = "prep" | "live" | "review";

/**
 * `entry` is the team shown on the left. `me` is the viewer's own team when they are looking at a matchup they are
 * not in; the page then names both sides instead of saying "you".
 */
export function viewHref(leagueId: number, gw: number, opts: { entry?: number | null; mode?: ModeParam | null; me?: number | null } = {}) {
  const q = new URLSearchParams();
  if (opts.entry) q.set("entry", String(opts.entry));
  if (opts.me && opts.me !== opts.entry) q.set("me", String(opts.me));
  if (opts.mode) q.set("mode", opts.mode);
  const s = q.toString();
  return `/league/${leagueId}/gw/${gw}${s ? `?${s}` : ""}`;
}

export const entryStorageKey = (leagueId: number) => `fpl-h2h:entry:${leagueId}`;
export const LAST_LEAGUE_KEY = "fpl-h2h:league";

export function readStorage(key: string): string | null {
  try { return window.localStorage.getItem(key); } catch { return null; }
}
export function writeStorage(key: string, value: string) {
  try { window.localStorage.setItem(key, value); } catch { /* private mode etc. */ }
}

export function seasonHref(leagueId: number, entry?: number | null) {
  return `/league/${leagueId}/season${entry ? `?entry=${entry}` : ""}`;
}
