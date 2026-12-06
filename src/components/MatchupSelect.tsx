"use client";

import { useRouter } from "next/navigation";
import { announceNavigation } from "./NavPending";

export interface MatchupOption {
  href: string;
  label: string;
  current: boolean;
}

/** Phone-size matchup switcher: the league's matches for this gameweek in a native select. */
export default function MatchupSelect({ options }: { options: MatchupOption[] }) {
  const router = useRouter();
  const current = options.find((o) => o.current)?.href ?? "";
  return (
    <label className="mx-select">
      <span className="sr-only">Matchup</span>
      <select value={current} onChange={(e) => {
        announceNavigation();
        router.push(e.target.value);
      }}>
        {!current && <option value="">Pick a matchup</option>}
        {options.map((o) => (
          <option key={o.href} value={o.href}>{o.label}</option>
        ))}
      </select>
    </label>
  );
}
