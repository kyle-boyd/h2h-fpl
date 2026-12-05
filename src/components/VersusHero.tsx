import type { ReactNode } from "react";

export interface HeroSide {
  name: string;
  sub: ReactNode;
  chips?: ReactNode;
  /** The big number: live score, final score, or projected score in prep. */
  score: number;
}

interface Props {
  me: HeroSide;
  them: HeroSide;
  center: ReactNode;
  verdict: ReactNode;
  axis: { left: ReactNode; right: ReactNode };
  summary?: { kicker: string; text: ReactNode } | null;
  /** Side labels; "You" / "Opponent" unless viewing someone else's matchup. */
  tags?: { me: string; them: string };
}

/** You v them: names, big scores, the verdict and the win chance. The week's story is in the timeline below. */
export default function VersusHero({ me, them, center, verdict, axis, summary, tags = { me: "You", them: "Opponent" } }: Props) {
  return (
    <section className="panel vs" aria-label="Score">
      <div className="vs-top">
        <div className="vs-side me">
          <span className="tag me">{tags.me}</span>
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
          <span className="tag them">{tags.them}</span>
          <span className="vs-name" title={them.name}>{them.name}</span>
          <span className="vs-sub">{them.sub}</span>
          {them.chips && <span className="vs-chips">{them.chips}</span>}
        </div>
      </div>

      <div className="tug-axis">
        <span>{axis.left}</span>
        <span className="c">{center}</span>
        <span style={{ textAlign: "right" }}>{axis.right}</span>
      </div>

      {summary && (
        <p className="summary-line">
          <span className="kicker">{summary.kicker}</span>
          {summary.text}
        </p>
      )}
    </section>
  );
}
