"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { LAST_LEAGUE_KEY, seasonHref, viewHref, writeStorage, type ModeParam } from "@/lib/urls";
import LocalTime, { LONG } from "./LocalTime";
import { announceNavigation } from "./NavPending";
import GwPicker from "./GwPicker";
import InfoTip from "./InfoTip";
import ThemeToggle from "./ThemeToggle";

interface Props {
  leagueId: number;
  leagueName: string;
  gw: number;
  events: { id: number; name: string; deadline: string; finished: boolean }[];
  mode: ModeParam;
  autoMode: ModeParam;
  entry: number | null;
  /** The viewer's own team, when looking at someone else's matchup. */
  me?: number | null;
  deadline: string;
  fetchedAt: string;
}

const POLL_MS = 60_000;

const PHASES = ["prep", "live", "review"] as const;
const PHASE_LABEL = { prep: "Prep", live: "Live", review: "Review" } as const;

/** Why a phase has nothing to show for this gameweek. Each week has one phase at a time, set by the clock. */
function phaseReason(want: ModeParam, now: ModeParam, gw: number) {
  if (want === "prep") return `Prep is for before the deadline, while picks are hidden. GW ${gw} ${now === "live" ? "has started" : "is finished"}.`;
  if (want === "live") return now === "prep" ? `Live scores start once GW ${gw} kicks off.` : `GW ${gw} is finished, so nothing is live. Review covers the whole week.`;
  return `The review opens once every GW ${gw} match is finished.`;
}

/** The gameweek where a phase applies right now, if any. */
function phaseGw(want: ModeParam, events: Props["events"], now: number | null) {
  if (now === null) return null;
  if (want === "prep") return events.find((e) => Date.parse(e.deadline) > now)?.id ?? null;
  if (want === "live") return events.find((e) => Date.parse(e.deadline) <= now && !e.finished)?.id ?? null;
  return [...events].reverse().find((e) => e.finished)?.id ?? null;
}
const SHORT_TIME: Intl.DateTimeFormatOptions = { hour: "numeric", minute: "2-digit" };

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

export default function TopBar({ leagueId, leagueName, gw, events, mode, autoMode, entry, me = null, deadline, fetchedAt }: Props) {
  const router = useRouter();
  const now = useNow(1000);
  const [refreshing, startRefresh] = useTransition();
  const lastRefresh = useRef(0);
  // This league loaded, so it is the one the start page offers next time.
  useEffect(() => writeStorage(LAST_LEAGUE_KEY, String(leagueId)), [leagueId]);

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
      const to = e.key === "ArrowLeft" ? prev : e.key === "ArrowRight" ? next : null;
      if (!to) return;
      announceNavigation();
      router.push(viewHref(leagueId, to, { entry, me }));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [prev, next, leagueId, entry, me, router]);

  const deadlineMs = Date.parse(deadline);

  return (
    <header className="topbar">
      <Link className="league" href={viewHref(leagueId, gw, { entry: me ?? entry })}>{leagueName}</Link>

      <nav className="seg" aria-label="Gameweek">
        {prev ? (
          <Link href={viewHref(leagueId, prev, { entry, me })} aria-label={`Previous gameweek, ${prev}`}>←</Link>
        ) : (
          <span className="disabled" aria-hidden="true">←</span>
        )}
        <GwPicker gw={gw} events={events} hrefFor={(id) => viewHref(leagueId, id, { entry, me })} />
        {next ? (
          <Link href={viewHref(leagueId, next, { entry, me })} aria-label={`Next gameweek, ${next}`}>→</Link>
        ) : (
          <span className="disabled" aria-hidden="true">→</span>
        )}
      </nav>

      <div className="seg phases" role="group" aria-label={`GW ${gw} is in ${PHASE_LABEL[mode]}`}>
        {PHASES.map((m) =>
          m === mode ? (
            <span key={m} className={`phase-on${m === "live" ? " live" : ""}`} aria-current="step">{PHASE_LABEL[m]}</span>
          ) : (
            <InfoTip key={m} trigger={PHASE_LABEL[m]} triggerClass="phase-off" label={`${PHASE_LABEL[m]}: not available for GW ${gw}`} align="left">
              {phaseReason(m, mode, gw)}
              {(() => {
                const to = phaseGw(m, events, now);
                return to && to !== gw ? (
                  <> <Link href={viewHref(leagueId, to, { entry, me })}>Go to GW {to}</Link></>
                ) : null;
              })()}
            </InfoTip>
          ),
        )}
      </div>

      <Link className="season-link" href={seasonHref(leagueId, me ?? entry)}>Season</Link>

      <div className="status">
        {autoMode === "prep" && (
          <span>
            Deadline <LocalTime iso={deadline} opts={LONG} fallback="…" /> · <strong className="num">{now === null ? "…" : countdown(deadlineMs - now)}</strong>
          </span>
        )}
        {autoMode === "live" && (
          <span className="refresh">
            <span className="livepill"><span className="live-dot" aria-hidden="true" />Live</span>
            <span className="small">
              {refreshing ? "Updating…" : <>Updated <LocalTime iso={fetchedAt} opts={SHORT_TIME} fallback="…" /></>}
            </span>
            <button type="button" onClick={() => startRefresh(() => router.refresh())} disabled={refreshing}>
              Refresh now
            </button>
          </span>
        )}
        {autoMode === "review" && <span>Gameweek finished</span>}
        <ThemeToggle />
      </div>
    </header>
  );
}
