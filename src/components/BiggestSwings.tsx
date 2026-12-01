import type { MatchupView } from "@/lib/matchup";
import type { ScoredPick } from "@/lib/fpl/score";

interface Swing {
  key: string;
  name: string;
  detail: string;
  effect: number; // + helps you, − helps them
  provisional: boolean;
  stillToPlay: boolean;
}

const capText = (p: ScoredPick) => (p.isCaptain ? ` (C ×${p.multiplier})` : "");
const left = (p: ScoredPick) => p.state === "notStarted" || p.state === "playing";

/** Players moving the gap most: differentials count in full, shared players only by multiplier difference. */
export function swings(view: MatchupView): Swing[] {
  const g = view.matchup?.groups;
  if (!g) return [];
  const out: Swing[] = [
    ...g.onlyMine.map((p) => ({
      key: `m${p.playerId}`, name: p.name + capText(p), detail: "only you", effect: p.contribution,
      provisional: p.provisionalBonus > 0, stillToPlay: left(p),
    })),
    ...g.onlyTheirs.map((p) => ({
      key: `t${p.playerId}`, name: p.name + capText(p), detail: "only them", effect: -p.contribution,
      provisional: p.provisionalBonus > 0, stillToPlay: left(p),
    })),
    ...g.shared.map(({ mine, theirs, net }) => ({
      key: `s${mine.playerId}`,
      name: mine.name,
      detail: mine.isCaptain ? "shared, your captain" : theirs.isCaptain ? "shared, their captain" : "shared",
      effect: net, provisional: mine.provisionalBonus > 0, stillToPlay: left(mine),
    })),
  ];
  return out.filter((s) => s.effect !== 0).sort((a, b) => Math.abs(b.effect) - Math.abs(a.effect));
}

export default function BiggestSwings({ view, live }: { view: MatchupView; live: boolean }) {
  const list = swings(view).slice(0, 8);
  return (
    <section className="panel" aria-label="Biggest swings">
      <h2>Biggest swings</h2>
      {list.length === 0 ? (
        <p className="muted small">Nothing has moved the gap yet.</p>
      ) : (
        <ul className="facts">
          {list.map((s) => (
            <li key={s.key}>
              <span>
                <span style={{ color: "var(--ink)", fontWeight: 600 }}>{s.name}</span>{" "}
                <span className="small">· {s.detail}{s.provisional ? " · incl. provisional bonus" : ""}{live && s.stillToPlay ? " · still playing" : ""}</span>
              </span>
              <span className={`num ${s.effect > 0 ? "net-pos" : "net-neg"}`} style={{ whiteSpace: "nowrap" }}>
                {s.effect > 0 ? `+${s.effect} you` : `+${-s.effect} them`}
              </span>
            </li>
          ))}
        </ul>
      )}
      <p className="small muted">Shared players only count here when the multiplier differs.</p>
    </section>
  );
}
