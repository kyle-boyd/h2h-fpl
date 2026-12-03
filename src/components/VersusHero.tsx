import type { ReactNode } from "react";

export interface HeroSide {
  name: string;
  sub: ReactNode;
  chips?: ReactNode;
  /** The big number: live score, final score, or projected score in prep. */
  score: number;
}

type Spread = { mean: number; p10: number; p90: number };

interface Props {
  me: HeroSide;
  them: HeroSide;
  /** Your lead right now (you minus them). Left out in prep, where nothing is scored yet. */
  lead?: number | null;
  /** Final margin, you minus them: projected (live, prep) or expected at the deadline (review). */
  margin?: Spread | null;
  /** What the ring and band stand for, for tooltips. */
  marginLabel?: string;
  /** Live gameweek: the knot pulses. */
  live?: boolean;
  center: ReactNode;
  verdict: ReactNode;
  axis: { left: ReactNode; center: ReactNode; right: ReactNode };
  summary?: { kicker: string; text: ReactNode } | null;
}

const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : "0");

/**
 * You v them: names, big scores, and a tug-of-war rope. The centre line is level; the bar pulls towards
 * whoever leads, by how much. The band is the likely final margin, so a band that crosses the centre means
 * the result can still flip. You are always on the left.
 */
export default function VersusHero({ me, them, lead = null, margin = null, marginLabel = "Projected final margin", live = false, center, verdict, axis, summary }: Props) {
  const vals = [lead, margin?.mean, margin?.p10, margin?.p90].filter((v): v is number => v != null).map(Math.abs);
  const reach = Math.max(10, Math.ceil((Math.max(0, ...vals) * 1.15) / 5) * 5); // points from centre to each end
  const step = reach > 40 ? 20 : reach > 20 ? 10 : 5;
  // You lead -> towards the left. Position as % from the left edge.
  const x = (m: number) => 50 - (Math.max(-reach, Math.min(reach, m)) / reach) * 50;
  const ticks: number[] = [];
  for (let t = step; t < reach; t += step) ticks.push(t, -t);

  // The bar: lead now (solid) or, in prep, the projected margin (faded).
  const barVal = lead ?? (margin ? Math.round(margin.mean) : null);
  const projected = lead == null;
  const barSide = barVal == null || barVal === 0 ? null : barVal > 0 ? "me" : "them";
  const bandLo = margin ? x(margin.p90) : 0; // p90 is the most "you" end, so it is further left
  const bandHi = margin ? x(margin.p10) : 0;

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

      <div className="rope" aria-hidden="true">
        <span className="rope-end me">You win</span>
        <span className="rope-end them">They win</span>
        <div className="rope-half me" />
        <div className="rope-half them" />
        {ticks.map((t) => (
          <div key={t} className="rope-tick" style={{ left: `${x(t)}%` }}>{Math.abs(t) / reach <= 0.7 && <span>{Math.abs(t)}</span>}</div>
        ))}
        {margin && (
          <>
            {/* Band split at the centre so each part wears the colour of the side it favours. */}
            {bandLo < 50 && <div className="rope-band me" style={{ left: `${bandLo}%`, width: `${Math.min(50, bandHi) - bandLo}%` }} />}
            {bandHi > 50 && <div className="rope-band them" style={{ left: `${Math.max(50, bandLo)}%`, width: `${bandHi - Math.max(50, bandLo)}%` }} />}
            <div className="rope-band-hit" style={{ left: `${bandLo}%`, width: `${bandHi - bandLo}%` }}
              title={`${marginLabel}: likely ${signed(Math.round(margin.p10))} to ${signed(Math.round(margin.p90))} (80% of simulations), + = you ahead`} />
          </>
        )}
        {barSide && barVal != null && (
          <div className={`rope-bar ${barSide}${projected ? " projected" : ""}`}
            style={barSide === "me" ? { left: `${x(barVal)}%`, right: "50%" } : { left: "50%", right: `${100 - x(barVal)}%` }} />
        )}
        <div className="rope-mid" />
        {margin && !projected && (
          <div className="rope-ring" style={{ left: `${x(Math.round(margin.mean))}%` }} title={`${marginLabel} ${signed(Math.round(margin.mean))}`} />
        )}
        {barVal != null && (
          <>
            <div className={`rope-knot ${barSide ?? "level"}${projected ? " projected" : ""}${live ? " live" : ""}`} style={{ left: `${x(barVal)}%` }} />
            <div className={`rope-num ${barSide ?? "level"}`} style={{ left: `${x(barVal)}%` }}>
              {barVal === 0 ? "Level" : `${barSide === "me" ? "You" : "Them"} +${Math.abs(barVal)}`}
            </div>
          </>
        )}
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
