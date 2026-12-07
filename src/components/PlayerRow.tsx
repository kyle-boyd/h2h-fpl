import { positionShort, type ScoredPick } from "@/lib/fpl/score";
import InfoTip from "./InfoTip";
import { WhatIfDrawer, WhatIfToggle } from "./WhatIf";

/** Medical cross for injury and availability doubts. */
export function InjuryIcon({ size = 9 }: { size?: number }) {
  return (
    <svg className="inj-icon" width={size} height={size} viewBox="0 0 10 10" aria-hidden="true">
      <path d="M3.6 0h2.8v3.6H10v2.8H6.4V10H3.6V6.4H0V3.6h3.6z" fill="currentColor" />
    </svg>
  );
}

/** A short badge whose full meaning shows on hover or tap, so rows never grow. */
export function TipBadge({ text, kind = "", label, children }: { text: React.ReactNode; kind?: string; label: string; children: React.ReactNode }) {
  return <InfoTip trigger={text} triggerClass={`badge ${kind}`} label={label}>{children}</InfoTip>;
}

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
      {showCaptaincy && p.pickedCaptain && !p.isCaptain && (
        <TipBadge text="C ✕" kind="vc" label="Captain did not play">Picked as captain but did not play, so the armband passed to the vice.</TipBadge>
      )}
      {showCaptaincy && p.pickedVice && !p.isCaptain && <span className="badge vc" title="Vice captain">V</span>}
      {p.role === "subIn" && <TipBadge text="On" kind="in" label="Came on as a sub">Came on as an automatic sub.</TipBadge>}
      {p.role === "subOut" && (
        <TipBadge text="Out" kind="out" label="Replaced">Did not play, so a bench player came on in their place (automatic sub).</TipBadge>
      )}
      {p.subPending && (
        <TipBadge text="Sub?" kind="pending" label="Sub waiting">Did not play. A bench player whose game is not over yet may come on.</TipBadge>
      )}
      {p.provisionalBonus > 0 && (
        <TipBadge text={`+${p.provisionalBonus} B`} kind="prov" label="Provisional bonus">
          {p.provisionalBonus} bonus from current BPS, included in the points. FPL confirms it about an hour after full time.
        </TipBadge>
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
          <span className="nm-t">{p.name} <span className="muted small">{p.teamShort}</span></span>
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
