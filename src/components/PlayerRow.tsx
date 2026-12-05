import { positionShort, type ScoredPick } from "@/lib/fpl/score";
import { WhatIfDrawer, WhatIfToggle } from "./WhatIf";

export const LABELS: Record<string, string> = {
  minutes: "Minutes played",
  goals_scored: "Goals",
  assists: "Assists",
  clean_sheets: "Clean sheet",
  goals_conceded: "Goals conceded",
  own_goals: "Own goals",
  penalties_saved: "Penalties saved",
  penalties_missed: "Penalties missed",
  yellow_cards: "Yellow card",
  red_cards: "Red card",
  saves: "Saves",
  bonus: "Bonus",
  bonus_provisional: "Bonus (provisional, from BPS)",
  defensive_contribution: "Defensive contribution (DefCon)",
};

export function fixtureText(p: ScoredPick): string {
  if (p.state === "blank") return "No game this week";
  const opp = p.fixtures.map((f) => `${f.opponentShort} (${f.home ? "H" : "A"})`).join(", ");
  if (p.state === "notStarted") {
    const k = p.fixtures[0]?.kickoff;
    return `vs ${opp} · not played yet${k ? "" : ", date to be set"}`;
  }
  if (p.state === "playing") return `vs ${opp} · playing, ${p.minutes}'`;
  return `vs ${opp} · ${p.minutes === 0 ? "did not play" : `${p.minutes} min`}`;
}

export function Badges({ p, showCaptaincy = true }: { p: ScoredPick; showCaptaincy?: boolean }) {
  return (
    <>
      {showCaptaincy && p.isCaptain && <span className="badge" title="Captain">C ×{p.multiplier}</span>}
      {showCaptaincy && p.pickedCaptain && !p.isCaptain && <span className="badge vc" title="Picked captain, did not play">C (no)</span>}
      {showCaptaincy && p.pickedVice && !p.isCaptain && <span className="badge vc" title="Vice captain">V</span>}
      {p.role === "subIn" && <span className="badge in" title="Came on as an automatic sub">Sub on</span>}
      {p.role === "subOut" && <span className="badge out" title="Did not play, so a bench player came on in his place (automatic sub)">Didn&apos;t play · replaced</span>}
      {p.subPending && (
        <span className="badge pending" title="Did not play. A bench player whose game is not over yet may come on.">Sub waiting</span>
      )}
      {p.provisionalBonus > 0 && (
        <span className="badge prov" title="Bonus from current BPS. FPL confirms it about an hour after full time.">
          +{p.provisionalBonus} bonus (provisional)
        </span>
      )}
    </>
  );
}

export default function PlayerRow({ p, side }: { p: ScoredPick; side: "me" | "them" | "bench" }) {
  const scored = p.explain.filter((s) => s.points !== 0);
  return (
    <div className={`prow ${side}`}>
      <span className="pos">{positionShort(p.position)}</span>
      <div style={{ minWidth: 0 }}>
        <div className="nm">
          {p.name} <span className="muted small">{p.teamShort}</span>
          <Badges p={p} />
          <WhatIfToggle playerId={p.playerId} name={p.name} row={`${side}:${p.playerId}`} />
        </div>
        <details className="explain">
          <summary className="sub">{fixtureText(p)}</summary>
          {scored.length ? (
            <ul>
              {scored.map((s, i) => (
                <li key={i}>
                  {LABELS[s.identifier] ?? s.identifier.replace(/_/g, " ")}: {s.points > 0 ? "+" : ""}
                  {s.points}
                </li>
              ))}
            </ul>
          ) : (
            <ul><li>No points yet</li></ul>
          )}
        </details>
      </div>
      <span className="sub num" title="Raw points">
        {p.multiplier > 1 ? `${p.points} × ${p.multiplier}` : ""}
      </span>
      <span className="pts num" aria-label={`${side === "bench" ? p.points : p.contribution} points`}>
        {side === "bench" ? p.points : p.contribution}
      </span>
      <WhatIfDrawer playerId={p.playerId} row={`${side}:${p.playerId}`} />
    </div>
  );
}
