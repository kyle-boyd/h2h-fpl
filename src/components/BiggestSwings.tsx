import type { MatchupView } from "@/lib/matchup";
import type { ScoredPick } from "@/lib/fpl/score";
import { voice } from "@/lib/voice";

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
  const v = voice(view.voice);
  const out: Swing[] = [
    ...g.onlyMine.map((p) => ({
      key: `m${p.playerId}`, name: p.name + capText(p), detail: `only ${v.obj("me")}`, effect: p.contribution,
      provisional: p.provisionalBonus > 0, stillToPlay: left(p),
    })),
    ...g.onlyTheirs.map((p) => ({
      key: `t${p.playerId}`, name: p.name + capText(p), detail: `only ${v.obj("them")}`, effect: -p.contribution,
      provisional: p.provisionalBonus > 0, stillToPlay: left(p),
    })),
    ...g.shared.map(({ mine, theirs, net }) => ({
      key: `s${mine.playerId}`,
      name: mine.name,
      detail: mine.isCaptain ? `shared, ${v.poss("me")} captain` : theirs.isCaptain ? `shared, ${v.poss("them")} captain` : "shared",
      effect: net, provisional: mine.provisionalBonus > 0, stillToPlay: left(mine),
    })),
  ];
  return out.filter((s) => s.effect !== 0).sort((a, b) => Math.abs(b.effect) - Math.abs(a.effect));
}

export default function BiggestSwings({ view, live }: { view: MatchupView; live: boolean }) {
  const list = swings(view).slice(0, 8);
  const max = Math.max(1, ...list.map((s) => Math.abs(s.effect)));
  const v = voice(view.voice);
  return (
    <section className="panel" aria-label="Biggest swings">
      <h2>Biggest swings <span>{v.obj("me")} → · ← {v.obj("them")}</span></h2>
      {list.length === 0 ? (
        <p className="muted small" style={{ margin: 0 }}>Nothing has moved the gap yet.</p>
      ) : (
        <div>
          {list.map((s) => {
            const w = (Math.abs(s.effect) / max) * 40; // % of the track, per side
            const mine = s.effect > 0;
            const label = `${s.name}: ${mine ? `+${s.effect} to ${v.obj("me")}` : `+${-s.effect} to ${v.obj("them")}`}, ${s.detail}`;
            return (
              <div key={s.key} className="sw" title={label}>
                <span className="sw-lbl">
                  <span style={{ fontWeight: 600 }}>{s.name}</span>{" "}
                  <small>· {s.detail}{s.provisional ? " · incl. provisional bonus" : ""}{live && s.stillToPlay ? " · still playing" : ""}</small>
                </span>
                <span className="sw-track" role="img" aria-label={label}>
                  <span className={`sw-fill ${mine ? "me" : "them"}`} style={{ width: `${w}%` }} />
                  <span className="sw-val num" style={mine ? { left: `calc(50% + ${w}% + 5px)`, color: "var(--me)" } : { right: `calc(50% + ${w}% + 5px)`, color: "var(--them)" }}>
                    {Math.abs(s.effect)}
                  </span>
                </span>
              </div>
            );
          })}
        </div>
      )}
      <p className="small muted" style={{ margin: "8px 0 0" }}>Shared players only count here when the multiplier differs.</p>
    </section>
  );
}
