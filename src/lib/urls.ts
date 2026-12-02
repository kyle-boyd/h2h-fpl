export type ModeParam = "prep" | "live" | "review";

export function viewHref(leagueId: number, gw: number, opts: { entry?: number | null; mode?: ModeParam | null } = {}) {
  const q = new URLSearchParams();
  if (opts.entry) q.set("entry", String(opts.entry));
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
