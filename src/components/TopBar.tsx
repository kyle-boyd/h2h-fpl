"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { seasonHref, viewHref, type ModeParam } from "@/lib/urls";

interface Props {
  leagueId: number;
  leagueName: string;
  gw: number;
  events: { id: number; name: string; deadline: string; finished: boolean }[];
  mode: ModeParam;
  autoMode: ModeParam;
  entry: number | null;
  deadline: string;
  fetchedAt: string;
}

const POLL_MS = 60_000;

function useNow(intervalMs: number) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}

function countdown(ms: number) {
  if (ms <= 0) return "Deadline passed";
  const d = Math.floor(ms / 86400000);
  const h = Math.floor((ms % 86400000) / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  return d > 0 ? `${d}d ${h}h ${m}m` : `${h}h ${m}m ${s}s`;
}

export default function TopBar({ leagueId, leagueName, gw, events, mode, autoMode, entry, deadline, fetchedAt }: Props) {
  const router = useRouter();
  const now = useNow(1000);
  const [refreshing, startRefresh] = useTransition();
  const lastRefresh = useRef(0);

  // Live polling: re-render from the server every minute while the tab is visible,
  // and straight away when the user comes back to a stale tab.
  useEffect(() => {
    if (autoMode !== "live") return;
    lastRefresh.current = Date.now();
    const refresh = () => {
      if (document.visibilityState !== "visible") return;
      lastRefresh.current = Date.now();
      startRefresh(() => router.refresh());
    };
    const t = setInterval(refresh, POLL_MS);
    const onVis = () => {
      if (document.visibilityState === "visible" && Date.now() - lastRefresh.current > POLL_MS) refresh();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [autoMode, router]);

  // When the deadline passes on an open prep page, reload so it flips to live.
  const deadlinePassed = now !== null && now >= Date.parse(deadline);
  useEffect(() => {
    if (autoMode === "prep" && deadlinePassed) {
      const t = setTimeout(() => startRefresh(() => router.refresh()), 15_000);
      return () => clearTimeout(t);
    }
  }, [autoMode, deadlinePassed, router]);
  const ids = events.map((e) => e.id);
  const prev = ids.includes(gw - 1) ? gw - 1 : null;
  const next = ids.includes(gw + 1) ? gw + 1 : null;

  // Keyboard arrows move gameweeks, unless the user is typing in a field.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "SELECT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      if (e.key === "ArrowLeft" && prev) router.push(viewHref(leagueId, prev, { entry }));
      if (e.key === "ArrowRight" && next) router.push(viewHref(leagueId, next, { entry }));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [prev, next, leagueId, entry, router]);

  const deadlineMs = Date.parse(deadline);
  const deadlineLocal = new Date(deadlineMs).toLocaleString(undefined, {
    weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short",
  });

  return (
    <header className="topbar">
      <Link className="league" href={viewHref(leagueId, gw, { entry })}>{leagueName}</Link>

      <nav className="gwpicker" aria-label="Gameweek">
        {prev ? (
          <Link href={viewHref(leagueId, prev, { entry })} aria-label={`Previous gameweek, ${prev}`}>←</Link>
        ) : (
          <span className="disabled" aria-hidden="true">←</span>
        )}
        <label className="small" htmlFor="gw-select" style={{ position: "absolute", left: -9999 }}>Gameweek</label>
        <select
          id="gw-select"
          value={gw}
          onChange={(e) => router.push(viewHref(leagueId, Number(e.target.value), { entry }))}
        >
          {events.map((e) => (
            <option key={e.id} value={e.id}>GW {e.id}</option>
          ))}
        </select>
        {next ? (
          <Link href={viewHref(leagueId, next, { entry })} aria-label={`Next gameweek, ${next}`}>→</Link>
        ) : (
          <span className="disabled" aria-hidden="true">→</span>
        )}
      </nav>

      <nav className="modes" aria-label="Mode">
        {(["prep", "live", "review"] as const).map((m) => (
          <Link
            key={m}
            href={viewHref(leagueId, gw, { entry, mode: m === autoMode ? null : m })}
            aria-current={m === mode ? "true" : undefined}
            className={m === autoMode ? "auto" : undefined}
            title={m === autoMode ? "Automatic mode for this gameweek" : undefined}
          >
            {m === "prep" ? "Prep" : m === "live" ? "Live" : "Review"}
          </Link>
        ))}
      </nav>

      <Link className="season-link" href={seasonHref(leagueId, entry)}>Season</Link>

      <div className="status">
        {autoMode === "prep" && (
          <span title={deadlineLocal}>
            Deadline {deadlineLocal} · <strong className="num">{now === null ? "…" : countdown(deadlineMs - now)}</strong>
          </span>
        )}
        {autoMode === "live" && (
          <span className="refresh">
            <span><span className="live-dot" aria-hidden="true" />Live</span>
            <span className="small">
              {refreshing ? "Updating…" : `Updated ${new Date(fetchedAt).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}`}
            </span>
            <button type="button" onClick={() => startRefresh(() => router.refresh())} disabled={refreshing}>
              Refresh now
            </button>
          </span>
        )}
        {autoMode === "review" && <span>Gameweek finished</span>}
      </div>
    </header>
  );
}
