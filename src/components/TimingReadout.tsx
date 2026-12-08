"use client";

import { useEffect, useState } from "react";
import { readStorage, writeStorage } from "@/lib/urls";

interface Timing {
  serverMs: number;
  fplMs: number;
  fplCalls: number;
  fplCached: number;
  cold: boolean;
  instanceAgeS: number;
  region: string;
  steps: [string, number][];
}

const KEY = "fpl-h2h:timing";

/** Mark the moment a navigation starts, so the readout can show how long the wait was. */
export function markNavStart() {
  (window as unknown as { __navStart?: number }).__navStart = performance.now();
}

/**
 * Where the time went on the last page load. Hidden unless turned on with ?timing=1 (remembered on this browser;
 * ?timing=0 turns it off). For finding out why a page feels slow.
 */
export default function TimingReadout({ timing }: { timing: Timing }) {
  const [on, setOn] = useState(false);
  const [waitMs, setWaitMs] = useState<number | null>(null);

  useEffect(() => {
    const q = new URLSearchParams(location.search).get("timing");
    if (q === "1" || q === "0") writeStorage(KEY, q);
    setOn(readStorage(KEY) === "1");
  }, []);

  useEffect(() => {
    const w = window as unknown as { __navStart?: number };
    if (w.__navStart !== undefined) {
      setWaitMs(Math.round(performance.now() - w.__navStart));
      w.__navStart = undefined;
    } else {
      const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
      setWaitMs(nav ? Math.round(nav.responseEnd - nav.startTime) : null);
    }
  }, [timing]);

  if (!on) return null;
  const s = (ms: number) => (ms >= 1000 ? `${(ms / 1000).toFixed(1)}s` : `${ms}ms`);
  const net = waitMs !== null ? waitMs - timing.serverMs : null;
  return (
    <div className="timing" role="status">
      <b>You waited {waitMs !== null ? s(waitMs) : "?"}</b>
      <span>Server {s(timing.serverMs)}, of which waiting on FPL {s(timing.fplMs)} ({timing.fplCalls} fetches, {timing.fplCached} more from memory)</span>
      <span>{net !== null && net >= 0 ? `Network and browser ${s(net)}` : "Page was already loaded (prefetched or recent)"}</span>
      <span className="timing-steps">
        {timing.steps.map(([l, t], i) => `${l} ${t - (i ? timing.steps[i - 1][1] : 0)}ms`).join(" · ")}
      </span>
      <span>{timing.cold ? "Cold start" : `Warm server, up ${timing.instanceAgeS}s`} · {timing.region}</span>
    </div>
  );
}
