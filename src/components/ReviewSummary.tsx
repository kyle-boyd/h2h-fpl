import type { MatchupView } from "@/lib/matchup";
import { bestWorst } from "@/lib/review";
import type { ScoredPick } from "@/lib/fpl/score";
import { voice } from "@/lib/voice";
import InfoTip from "./InfoTip";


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
  const r = view.review;
  const mine = bestWorst(me);
  const theirs = bestWorst(them);
  const expected = r?.expected ?? {};
  const v = voice(view.voice);

  // The deadline chance, expected and actual scores and the luck verdict are in the hero; this panel keeps what
  // is only here: how the score ranked league-wide, and who over- or under-delivered against expectations.
  return (
    <section className="panel" aria-label="Review">
      <h2>
        Luck check
        <InfoTip label="Where these numbers come from">
          &ldquo;Exp&rdquo; and the deadline win chance come from the projection model using only earlier gameweeks,
          simulated 4,000 times with the teams as picked (before autosubs).
          {r?.kickoff && r.basedOnGws < 4 && ` Rough this week: the model had only ${r.basedOnGws} earlier gameweek${r.basedOnGws === 1 ? "" : "s"} to learn from.`}
        </InfoTip>
      </h2>
      {r && (
        <p className="small" style={{ marginTop: 0 }}>
          {v.Poss("me")} {me.netPoints} would have beaten <strong>{r.allPlay.beat}</strong> of {r.allPlay.of} teams this week
          {r.allPlay.drew ? ` (drawn with ${r.allPlay.drew})` : ""}.
        </p>
      )}
      <h3><span className="tag me" style={{ padding: "1px 6px", borderRadius: 4 }}>{v.shortTag("me")}</span> {m.me.teamName}</h3>
      <ul className="facts">
        <PickList title="Best" picks={mine.best} expected={expected} />
        <PickList title="Worst" picks={mine.worst} expected={expected} />
      </ul>
      <h3><span className="tag them" style={{ padding: "1px 6px", borderRadius: 4 }}>{v.shortTag("them")}</span> {m.them.teamName}</h3>
      <ul className="facts">
        <PickList title="Best" picks={theirs.best} expected={expected} />
        <PickList title="Worst" picks={theirs.worst} expected={expected} />
      </ul>
    </section>
  );
}
