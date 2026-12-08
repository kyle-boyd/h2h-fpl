"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { LAST_LEAGUE_KEY, readStorage } from "@/lib/urls";

/** Start page: pick a head to head league by its FPL ID. */
export default function Home() {
  const router = useRouter();
  const [league, setLeague] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    // Only leagues that loaded successfully are remembered (the league page saves them), so a typo is not prefilled.
    setLeague(readStorage(LAST_LEAGUE_KEY) ?? "");
  }, []);
  const check = (v: string) => {
    const id = v.trim();
    if (!id) return "Enter your league ID.";
    if (!/^\d+$/.test(id)) return "A league ID is a number, like 123456. It has no letters or spaces.";
    return null;
  };
  return (
    <main className="picker panel">
      <h2>Head to head matchup</h2>
      <p>
        Enter your FPL head to head league ID. Open your league on the FPL site: the ID is the number in the address,
        as in fantasy.premierleague.com/<wbr />leagues/<wbr /><b>123456</b>/<wbr />standings/h.
      </p>
      <form
        className="form-row"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          const problem = check(league);
          setError(problem);
          if (problem) return;
          setBusy(true);
          router.push(`/league/${league.trim()}`);
        }}
      >
        <label htmlFor="league" className="sr-only">League ID</label>
        <input
          id="league"
          inputMode="numeric"
          autoComplete="off"
          placeholder="League ID, e.g. 123456"
          value={league}
          aria-invalid={!!error}
          aria-describedby={error ? "league-error" : undefined}
          onChange={(e) => { setLeague(e.target.value); if (error) setError(check(e.target.value)); }}
        />
        <button className="btn" type="submit" disabled={busy}>{busy ? "Opening…" : "Open"}</button>
      </form>
      {error && <p id="league-error" className="field-error" role="alert">{error}</p>}
    </main>
  );
}
