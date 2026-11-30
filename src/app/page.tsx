"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { LAST_LEAGUE_KEY, readStorage, writeStorage } from "@/lib/urls";

export default function Home() {
  const router = useRouter();
  const [league, setLeague] = useState("");
  useEffect(() => {
    setLeague(readStorage(LAST_LEAGUE_KEY) ?? "");
  }, []);
  return (
    <main className="picker panel">
      <h2>Head to head matchup</h2>
      <p>Enter your FPL head to head league ID. It is the number in the league URL on the FPL site.</p>
      <form
        className="form-row"
        onSubmit={(e) => {
          e.preventDefault();
          const id = league.trim();
          if (!/^\d+$/.test(id)) return;
          writeStorage(LAST_LEAGUE_KEY, id);
          router.push(`/league/${id}`);
        }}
      >
        <label htmlFor="league" style={{ position: "absolute", left: -9999 }}>League ID</label>
        <input id="league" inputMode="numeric" placeholder="e.g. 989217" value={league} onChange={(e) => setLeague(e.target.value)} />
        <button className="btn" type="submit">Open</button>
      </form>
    </main>
  );
}
