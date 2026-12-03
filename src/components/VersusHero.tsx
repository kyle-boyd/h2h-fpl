import type { ReactNode } from "react";

export interface HeroSide {
  name: string;
  sub: ReactNode;
  chips?: ReactNode;
  /** The big number: live score, final score, or projected score in prep. */
  score: number;
  /** Where the solid bar ends. */
  bar: number;
  /** Likely final range (80%), drawn as a dashed landing zone. */
  range?: { p10: number; p90: number } | null;
}

interface Props {
  me: HeroSide;
  them: HeroSide;
  /** Prep: the bars are projections, not points scored, so draw them faded. */
  projected?: boolean;
  center: ReactNode;
  verdict: ReactNode;
  axis: { left: ReactNode; center: ReactNode; right: ReactNode };
  summary?: { kicker: string; text: ReactNode } | null;
}

/** You v them: names, big scores, and a tug-of-war bar growing out from the centre line. */
export default function VersusHero({ me, them, projected = false, center, verdict, axis, summary }: Props) {
  const top = Math.max(me.bar, them.bar, me.range?.p90 ?? 0, them.range?.p90 ?? 0, 40);
  const scale = Math.ceil((top * 1.08) / 10) * 10; // points per half of the bar
  const pct = (v: number) => (Math.max(0, v) / scale) * 50;
  const zone = (r: HeroSide["range"], side: "me" | "them") =>
    r ? (
      <div
        className={`tug-zone ${side}`}
        style={side === "me"
          ? { right: `${50 + pct(r.p10)}%`, width: `${Math.max(0.8, pct(r.p90) - pct(r.p10))}%` }
          : { left: `${50 + pct(r.p10)}%`, width: `${Math.max(0.8, pct(r.p90) - pct(r.p10))}%` }}
        title={`Likely final ${r.p10}–${r.p90}`}
      />
    ) : null;

  return (
    <section className="panel vs" aria-label="Score">
      <div className="vs-top">
        <div className="vs-side me">
          <span className="tag me">You</span>
          <span className="vs-name" title={me.name}>{me.name}</span>
          <span className="vs-sub">{me.sub}</span>
          {me.chips && <span className="vs-chips">{me.chips}</span>}
        </div>
        <div className="vs-center">
          <div className="vs-scores" aria-label={`${me.score} to ${them.score}`}>
            <span className="score-big me">{me.score}</span>
            <span className="score-dash" aria-hidden="true" />
            <span className="score-big them">{them.score}</span>
          </div>
          <div className="vs-verdict">{verdict}</div>
        </div>
        <div className="vs-side them">
          <span className="tag them">Opponent</span>
          <span className="vs-name" title={them.name}>{them.name}</span>
          <span className="vs-sub">{them.sub}</span>
          {them.chips && <span className="vs-chips">{them.chips}</span>}
        </div>
      </div>

      <div className="tug" aria-hidden="true">
        {zone(me.range, "me")}
        {zone(them.range, "them")}
        <div className={`tug-bar me${projected ? " projected" : ""}`} style={{ width: `${pct(me.bar)}%` }}>{pct(me.bar) > 4 ? me.bar : ""}</div>
        <div className={`tug-bar them${projected ? " projected" : ""}`} style={{ width: `${pct(them.bar)}%` }}>{pct(them.bar) > 4 ? them.bar : ""}</div>
        <div className="tug-mid" />
      </div>
      <div className="tug-axis">
        <span>{axis.left}</span>
        <span className="c">{center}</span>
        <span style={{ textAlign: "right" }}>{axis.right}</span>
      </div>
      {axis.center && <p className="small muted" style={{ textAlign: "center", margin: "6px 0 0" }}>{axis.center}</p>}

      {summary && (
        <p className="summary-line">
          <span className="kicker">{summary.kicker}</span>
          {summary.text}
        </p>
      )}
    </section>
  );
}
