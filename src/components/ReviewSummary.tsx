import type { MatchupView } from "@/lib/matchup";
import { bestWorst, decider } from "@/lib/review";
import type { ScoredPick } from "@/lib/fpl/score";
import { formatChance } from "@/lib/fpl/sim";

function luckWord(p: number, diff: number): string {
  if (diff === 0) return p > 0.65 ? "A draw you were expected to win" : p < 0.35 ? "A draw you were expected to lose" : "A draw in a close call";
  const won = diff > 0;
  if (won) return p < 0.35 ? "Lucky win" : p < 0.65 ? "Won a coin flip" : "Expected win";
  return p > 0.65 ? "Unlucky loss" : p > 0.35 ? "Lost a coin flip" : "Expected loss";
}

function PickList({ title, picks, expected }: { title: string; picks: ScoredPick[]; expected: Record<number, number> }) {
  return (
    <li>
      <span>{title}</span>
      <span style={{ textAlign: "right" }}>
        {picks.map((p) => {
          const exp = expected[p.playerId];
          return (
            <div key={p.playerId} className="num">
              {p.name}
              {p.isCaptain ? ` (C ×${p.multiplier})` : ""} <strong>{p.contribution}</strong>
              {exp !== undefined && <span className="small muted"> · exp {exp}</span>}
            </div>
          );
        })}
      </span>
    </li>
  );
}

export default function ReviewSummary({ view }: { view: MatchupView }) {
  const m = view.matchup!;
  const me = m.me.team!;
  const them = m.them.team!;
  const diff = me.netPoints - them.netPoints;
  const { line } = decider(me, them, m.groups!);
  const r = view.review;
  const mine = bestWorst(me);
  const theirs = bestWorst(them);
  const expected = r?.expected ?? {};

  return (
    <section className="panel" aria-label="Review">
      <h2>What decided it</h2>
      <p className="decider">{line}</p>

      <h3>Luck check</h3>
      {r?.kickoff ? (
        <>
        <ul className="facts">
          <li>
            <span title="With the teams as picked, before any match started">Win chance at the deadline</span>
            <span className="num">{formatChance(r.kickoff.winChance)}</span>
          </li>
          <li>
            <span>Expected score at the deadline</span>
            <span className="num">
              <span style={{ color: "var(--me)" }}>{r.kickoff.me.mean}</span> v{" "}
              <span style={{ color: "var(--them)" }}>{r.kickoff.them.mean}</span>
            </span>
          </li>
          <li>
            <span>Actual score</span>
            <span className="num">
              <span style={{ color: "var(--me)" }}>{me.netPoints}</span> v{" "}
              <span style={{ color: "var(--them)" }}>{them.netPoints}</span>
            </span>
          </li>
          <li><strong>{luckWord(r.kickoff.winChance, diff)}</strong><span /></li>
        </ul>
        {r.basedOnGws < 4 && (
          <p className="small notice" style={{ margin: "6px 0" }}>
            Rough: the model had only {r.basedOnGws} earlier gameweek{r.basedOnGws === 1 ? "" : "s"} to learn from, and
            early-season projections run low.
          </p>
        )}
        </>
      ) : (
        <p className="small muted">No projection for the first gameweek (no earlier weeks to learn from).</p>
      )}
      {r && (
        <p className="small">
          Your {me.netPoints} would have beaten <strong>{r.allPlay.beat}</strong> of {r.allPlay.of} teams this week
          {r.allPlay.drew ? ` (drawn with ${r.allPlay.drew})` : ""}.
        </p>
      )}

      <h3><span className="tag me" style={{ padding: "1px 6px", borderRadius: 4 }}>You</span> {m.me.teamName}</h3>
      <ul className="facts">
        <PickList title="Best" picks={mine.best} expected={expected} />
        <PickList title="Worst" picks={mine.worst} expected={expected} />
      </ul>
      <h3><span className="tag them" style={{ padding: "1px 6px", borderRadius: 4 }}>Opp</span> {m.them.teamName}</h3>
      <ul className="facts">
        <PickList title="Best" picks={theirs.best} expected={expected} />
        <PickList title="Worst" picks={theirs.worst} expected={expected} />
      </ul>
      <p className="small muted">
        &ldquo;Exp&rdquo; and the deadline win chance come from the projection model using only earlier gameweeks,
        simulated 4,000 times with the teams as picked (before autosubs).
      </p>
    </section>
  );
}
