import type { ReactNode } from "react";

export interface HeroSide {
  name: string;
  sub: ReactNode;
  chips?: ReactNode;
  /** The big number: live score, final score, or projected score in prep. */
  score: number;
  /** Points scored so far (solid dot). Left out in prep, where nothing is scored yet. */
  now?: number | null;
  /** Projected final (live, prep) or expected at the deadline (review): hollow ring. */
  mean?: number | null;
  /** Likely final range (80%), drawn as a band. */
  range?: { p10: number; p90: number } | null;
}

interface Props {
  me: HeroSide;
  them: HeroSide;
  center: ReactNode;
  verdict: ReactNode;
  axis: { left: ReactNode; center: ReactNode; right: ReactNode };
  summary?: { kicker: string; text: ReactNode } | null;
  /** Live gameweek: the "now" dots pulse. */
  live?: boolean;
  /** Review: the ring is the expectation at the deadline, so the link to it is dashed. */
  meanLabel?: string;
}

/** You v them: names, big scores, and both teams on one shared number line so ranges can be compared directly. */
export default function VersusHero({ me, them, center, verdict, axis, summary, live = false, meanLabel = "Projected" }: Props) {
  const vals = [me, them].flatMap((t) => [t.now, t.mean, t.range?.p10, t.range?.p90, t.score]).filter((v): v is number => v != null);
  let lo = Math.max(0, Math.floor((Math.min(...vals) * 0.85) / 10) * 10);
  let hi = Math.ceil((Math.max(...vals) * 1.08) / 10) * 10;
  if (hi - lo < 30) { const pad = (30 - (hi - lo)) / 2; lo = Math.max(0, Math.floor((lo - pad) / 10) * 10); hi = lo + Math.max(30, Math.ceil((hi + pad - lo) / 10) * 10); }
  const step = hi - lo > 60 ? 20 : 10;
  const ticks: number[] = [];
  for (let t = Math.ceil(lo / step) * step; t <= hi; t += step) ticks.push(t);
  const x = (v: number) => `${((v - lo) / (hi - lo)) * 100}%`;

  const lane = (t: HeroSide, side: "me" | "them") => {
    const label = t.now ?? t.mean;
    return (
      <>
        {t.range && (
          <div className={`sl-band ${side}`} style={{ left: x(t.range.p10), width: `calc(${x(t.range.p90)} - ${x(t.range.p10)})` }}
            title={`Likely final ${t.range.p10}–${t.range.p90} (80% of simulations)`} />
        )}
        {t.now != null && t.mean != null && t.mean !== t.now && (
          <div className={`sl-link ${side}${meanLabel === "Projected" ? "" : " dashed"}`}
            style={{ left: x(Math.min(t.now, t.mean)), width: `calc(${x(Math.max(t.now, t.mean))} - ${x(Math.min(t.now, t.mean))})` }} />
        )}
        {t.mean != null && (
          <div className={`sl-ring ${side}`} style={{ left: x(t.mean) }} title={`${meanLabel} ${t.mean}`} />
        )}
        {t.now != null && (
          <div className={`sl-dot ${side}${live ? " live" : ""}`} style={{ left: x(t.now) }} title={`Now ${t.now}`} />
        )}
        {label != null && <div className={`sl-num ${side}`} style={{ left: x(label) }}>{label}</div>}
      </>
    );
  };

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

      <div className="sl" aria-hidden="true">
        {ticks.map((t) => (
          <div key={t} className="sl-tick" style={{ left: x(t) }}><span>{t}</span></div>
        ))}
        <div className="sl-track" />
        {lane(them, "them")}
        {lane(me, "me")}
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
