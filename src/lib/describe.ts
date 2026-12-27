/**
 * Turn a change in a player's FPL stats into words: "scores", "assist, bonus", "loses clean sheet".
 * Only stats whose points changed are described, so a goal conceded that costs nothing says nothing.
 */
export interface StatLike {
  identifier: string;
  value: number;
  points: number;
}

const times = (n: number, one: string, many: (n: number) => string) => (n === 1 ? one : many(n));

function word(id: string, dv: number, dp: number): string | null {
  switch (id) {
    case "goals_scored": return dv > 0 ? times(dv, "scores", (n) => `scores ${n}`) : "goal taken off";
    case "assists": return dv > 0 ? times(dv, "assist", (n) => `${n} assists`) : "assist taken off";
    case "clean_sheets": return dp > 0 ? "clean sheet" : "loses clean sheet";
    case "goals_conceded": return dp < 0 ? "concedes" : null;
    case "saves": return dp > 0 ? "saves" : null;
    case "penalties_saved": return "saves a penalty";
    case "penalties_missed": return "misses a penalty";
    case "own_goals": return "own goal";
    case "yellow_cards": return dv > 0 ? "booked" : "booking taken off";
    case "red_cards": return dv > 0 ? "sent off" : "red card taken off";
    case "bonus": return "bonus";
    case "bonus_provisional": return "provisional bonus";
    case "defensive_contribution":
    case "defensive_contributions": return dp > 0 ? "defensive contribution" : null;
    case "minutes": return null; // handled by the caller, which knows whether this is a whole match or a moment
    default: return id.replace(/_/g, " ");
  }
}

const sum = (stats: StatLike[]) => {
  const m = new Map<string, { value: number; points: number }>();
  for (const s of stats) {
    const o = m.get(s.identifier) ?? { value: 0, points: 0 };
    m.set(s.identifier, { value: o.value + s.value, points: o.points + s.points });
  }
  return m;
};

/**
 * What changed between two snapshots of one player's stats. `moment` is true for a recorded moment (minutes
 * points then mean coming on or reaching 60), false for a whole match (minutes are left out unless that is all).
 */
export function describeChange(before: StatLike[], after: StatLike[], moment: boolean): string {
  const a = sum(before), b = sum(after);
  const out: string[] = [];
  let minutes: string | null = null;
  for (const id of new Set([...a.keys(), ...b.keys()])) {
    const x = a.get(id) ?? { value: 0, points: 0 }, y = b.get(id) ?? { value: 0, points: 0 };
    const dv = y.value - x.value, dp = y.points - x.points;
    if (id === "minutes") {
      if (moment) minutes = x.points === 0 && y.points > 0 ? "on the pitch" : x.points < 2 && y.points === 2 ? "60 minutes" : null;
      else minutes = y.points > 0 ? "played" : null;
      continue;
    }
    if (dp === 0) continue;
    const w = word(id, dv, dp);
    if (w) out.push(w);
  }
  if (moment && minutes) out.push(minutes);
  if (!out.length && minutes) out.push(minutes);
  return out.join(", ");
}
