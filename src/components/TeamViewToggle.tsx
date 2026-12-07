"use client";

import { useEffect, useState } from "react";
import { readStorage, writeStorage } from "@/lib/urls";

export const TEAM_VIEW_KEY = "fpl-h2h:teamView";
type Mode = "list" | "pitch";

/**
 * List / Pitch switch. The choice is set on <html data-team-view>, so every team panel on the page follows it
 * (CSS hides the other view), and is remembered on this browser. The layout script applies it before first paint.
 */
export default function TeamViewToggle() {
  const [mode, setMode] = useState<Mode>("list");
  useEffect(() => {
    if (readStorage(TEAM_VIEW_KEY) === "pitch") setMode("pitch");
  }, []);
  const pick = (m: Mode) => {
    document.documentElement.dataset.teamView = m;
    writeStorage(TEAM_VIEW_KEY, m);
    setMode(m);
  };
  return (
    <span className="seg" role="group" aria-label="Team view">
      {(["list", "pitch"] as const).map((m) => (
        <button key={m} type="button" aria-pressed={mode === m} onClick={() => pick(m)}>
          {m === "list" ? "List" : "Pitch"}
        </button>
      ))}
    </span>
  );
}
