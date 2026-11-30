"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { entryStorageKey, readStorage, viewHref, writeStorage, type ModeParam } from "@/lib/urls";

interface Props {
  leagueId: number;
  gw: number;
  mode: ModeParam | null;
  teams: { entryId: number; entryName: string; playerName: string }[];
  /** true when the user asked to switch team: do not auto-redirect to the saved one. */
  forcePick: boolean;
  message?: string;
}

/** "Who are you?" Remembers the choice per league in localStorage. */
export default function EntryPicker({ leagueId, gw, mode, teams, forcePick, message }: Props) {
  const router = useRouter();
  const [checked, setChecked] = useState(forcePick);

  useEffect(() => {
    if (forcePick) return;
    const saved = Number(readStorage(entryStorageKey(leagueId)));
    if (saved && teams.some((t) => t.entryId === saved)) {
      router.replace(viewHref(leagueId, gw, { entry: saved, mode }));
    } else {
      setChecked(true);
    }
  }, [forcePick, leagueId, gw, mode, teams, router]);

  if (!checked) return <p className="picker muted">Loading…</p>;

  const choose = (id: number) => {
    writeStorage(entryStorageKey(leagueId), String(id));
    router.push(viewHref(leagueId, gw, { entry: id, mode }));
  };

  return (
    <div className="picker panel">
      <h2>Which team is yours?</h2>
      {message && <p className="notice">{message}</p>}
      <p className="muted small">We remember this on this browser. You can switch any time.</p>
      <ul>
        {teams.map((t) => (
          <li key={t.entryId}>
            <button type="button" onClick={() => choose(t.entryId)}>
              <strong>{t.entryName}</strong> <span className="muted">· {t.playerName}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
