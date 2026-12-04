import type { MatchupView } from "@/lib/matchup";
import { positionShort, type ScoredPick } from "@/lib/fpl/score";
import { formatChance } from "@/lib/fpl/sim";
import { summaryLine } from "@/lib/review";
import LocalTime from "./LocalTime";
import PlayerRow, { Badges, LABELS, fixtureText } from "./PlayerRow";
import StillToPlay from "./StillToPlay";
import VersusHero from "./VersusHero";
import WinTimeline from "./WinTimeline";
import { WhatIfDrawer, WhatIfToggle } from "./WhatIf";

const sum = (ps: ScoredPick[]) => ps.reduce((s, p) => s + p.contribution, 0);
const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${Math.abs(n)}` : "0");

const CHIP_NAMES: Record<string, string> = {
  bboost: "Bench Boost",
  "3xc": "Triple Captain",
  freehit: "Free Hit",
  wildcard: "Wildcard",
};
export const chipName = (c: string) => CHIP_NAMES[c] ?? c;
const POSITIONS = [1, 2, 3, 4] as const;
const KICKOFF: Intl.DateTimeFormatOptions = { weekday: "short", hour: "numeric", minute: "2-digit" };

export default function MatchupPanel({ view, finished }: { view: MatchupView; finished: boolean }) {
  const m = view.matchup!;
  const me = m.me.team!;
  const them = m.them.team!;
  const g = m.groups!;
  const diff = me.netPoints - them.netPoints;
  const pf = view.projectedFinal;

  const verdict = finished
    ? diff > 0 ? <>You won by <b>{diff}</b></> : diff < 0 ? <>You lost by <b>{-diff}</b></> : <b>Draw</b>
    : diff > 0 ? <>You lead by <b>{diff}</b></> : diff < 0 ? <>You trail by <b>{-diff}</b></> : <b>Level</b>;

  const chips = (t: typeof me) => (t.chip || t.transferCost ? (
    <>
      {t.chip && <span className="badge chip" style={{ marginLeft: 0 }}>{chipName(t.chip)}</span>}
      {t.transferCost > 0 && <span>Hit −{t.transferCost}</span>}
    </>
  ) : null);

  const summary =
    finished && view.review
      ? summaryLine(me, them, g, view.review.kickoff?.winChance ?? null)
      : null;

  return (
    <>
      <VersusHero
        me={{ name: m.me.teamName, sub: finished ? m.me.managerName : <>{m.me.managerName} · {toPlayText(me)}</>, chips: chips(me), score: me.netPoints }}
        them={{ name: m.them.teamName, sub: finished ? m.them.managerName : <>{m.them.managerName} · {toPlayText(them)}</>, chips: chips(them), score: them.netPoints }}
        lead={diff}
        margin={!finished ? pf?.margin ?? null : view.review?.kickoff?.margin ?? null}
        marginLabel={finished ? "Expected margin at the deadline" : "Projected final margin"}
        live={!finished}
        verdict={verdict}
        center={
          !finished && pf ? (
            <span className="winline" title="Share of 4,000 simulations of the rest of the gameweek that you win (draws count half)">
              <span className="pct" style={{ color: pf.winChance >= 0.5 ? "var(--me)" : "var(--them)" }}>{formatChance(pf.winChance)}</span>
              <span className="lbl">chance you win</span>
            </span>
          ) : finished && view.review?.kickoff ? (
            <span className="winline" title="Win chance at the deadline, with the teams as picked">
              <span className="pct" style={{ fontSize: 28 }}>{formatChance(view.review.kickoff.winChance)}</span>
              <span className="lbl">your chance at the deadline</span>
            </span>
          ) : null
        }
        axis={{
          left: !finished && pf ? <>Projected <b>{pf.me.mean}</b> ({pf.me.p10}–{pf.me.p90})</> : finished && view.review?.kickoff ? <>Expected <b>{view.review.kickoff.me.mean}</b></> : null,
          center: !finished && pf ? <>Bar = lead now · ○ projected final margin · band = likely final margin (80% of simulations)</> : finished && view.review?.kickoff ? <>Bar = final margin · ○ and band = margin expected at the deadline</> : null,
          right: !finished && pf ? <>Projected <b>{pf.them.mean}</b> ({pf.them.p10}–{pf.them.p90})</> : finished && view.review?.kickoff ? <>Expected <b>{view.review.kickoff.them.mean}</b></> : null,
        }}
        summary={summary}
      />

      {view.timeline && view.timeline.points.length > 0 && <WinTimeline timeline={view.timeline} finished={finished} />}

      {!finished && <StillToPlay view={view} />}

      <Differentials view={view} />

      <section className="panel" aria-label="Benches">
        <h2>Bench <span>{me.chip === "bboost" || them.chip === "bboost" ? "Bench Boost: all 15 count" : "Does not count unless autosubbed on"}</span></h2>
        <div className="groups">
          <div>
            <div className="group-head" style={{ marginTop: 0 }}><h3>Your bench</h3><span className="num muted">{me.benchPoints} pts left</span></div>
            {me.picks.filter((p) => !p.counts).map((p) => <PlayerRow key={p.playerId} p={p} side="bench" />)}
          </div>
          <div>
            <div className="group-head" style={{ marginTop: 0 }}><h3>Their bench</h3><span className="num muted">{them.benchPoints} pts left</span></div>
            {them.picks.filter((p) => !p.counts).map((p) => <PlayerRow key={p.playerId} p={p} side="bench" />)}
          </div>
        </div>
      </section>
    </>
  );
}

/** Mirrored chart: players only you have on the left, only they have on the right, lined up by position. */
function Differentials({ view }: { view: MatchupView }) {
  const m = view.matchup!;
  const g = m.groups!;
  const me = m.me.team!;
  const them = m.them.team!;
  const onlyMine = sum(g.onlyMine);
  const onlyTheirs = sum(g.onlyTheirs);
  const sharedNet = g.shared.reduce((s, x) => s + x.net, 0);
  const hitsNet = them.transferCost - me.transferCost;
  const diff = me.netPoints - them.netPoints;
  const max = Math.max(1, ...[...g.onlyMine, ...g.onlyTheirs].map((p) => p.contribution));

  const rows: React.ReactNode[] = [];
  for (const pos of POSITIONS) {
    const a = g.onlyMine.filter((p) => p.position === pos);
    const b = g.onlyTheirs.filter((p) => p.position === pos);
    const n = Math.max(a.length, b.length);
    if (!n) continue;
    if (rows.length) rows.push(<div key={`sep${pos}`} className="bf-sep" />);
    for (let i = 0; i < n; i++) {
      const pa = a[i], pb = b[i];
      rows.push(
        <div key={`${pos}-${i}`} className="bf-row">
          <Cell p={pa} side="me" max={max} />
          <span className="bf-pos">{i === 0 ? positionShort(pos) : ""}</span>
          <Cell p={pb} side="them" max={max} />
          {pa && <WhatIfDrawer playerId={pa.playerId} row={`me:${pa.playerId}`} />}
          {pb && <WhatIfDrawer playerId={pb.playerId} row={`them:${pb.playerId}`} />}
        </div>,
      );
    }
  }

  return (
    <section className="panel" aria-label="Differentials">
      <h2>Differentials decide the week <span>Shared players cancel out</span></h2>
      <p className="gap-eq num" aria-label="How the gap adds up">
        <span><b className="me">{onlyMine}</b> only yours</span>
        <span>−</span>
        <span><b className="them">{onlyTheirs}</b> only theirs</span>
        {sharedNet !== 0 && <><span>{sharedNet > 0 ? "+" : "−"}</span><span><b>{Math.abs(sharedNet)}</b> captain swing</span></>}
        {hitsNet !== 0 && <><span>{hitsNet > 0 ? "+" : "−"}</span><span><b>{Math.abs(hitsNet)}</b> hits</span></>}
        <span>=</span>
        <span><b className={diff > 0 ? "me" : diff < 0 ? "them" : ""}>{signed(diff)}</b> gap</span>
      </p>
      {rows.length ? rows : <p className="muted small">No differentials: both teams are identical.</p>}

      {g.shared.length > 0 && (
        <div className="shared-lane">
          <span>Shared:</span>
          {g.shared.map(({ mine, theirs, net }) => (
            <span key={mine.playerId} className={`shared-chip${net !== 0 ? " swing" : ""}`} title={net !== 0 ? "Different multiplier, so this player moves the gap" : "Same player both sides: cancels out"}>
              {mine.name}
              {mine.isCaptain && theirs.isCaptain ? " · C both" : mine.isCaptain ? " · your C" : theirs.isCaptain ? " · their C" : ""}
              <b className="num">{mine.contribution === theirs.contribution ? mine.contribution : `${mine.contribution} v ${theirs.contribution}`}</b>
              {net !== 0 && <span className={net > 0 ? "net-pos" : "net-neg"}>{net > 0 ? `+${net} you` : `+${-net} them`}</span>}
              <WhatIfToggle playerId={mine.playerId} name={mine.name} row={`shared:${mine.playerId}`} />
            </span>
          ))}
        </div>
      )}
      {g.shared.map(({ mine }) => (
        <div key={mine.playerId} className="bf-row" style={{ padding: 0 }}>
          <WhatIfDrawer playerId={mine.playerId} row={`shared:${mine.playerId}`} />
        </div>
      ))}
    </section>
  );
}

function Cell({ p, side, max }: { p: ScoredPick | undefined; side: "me" | "them"; max: number }) {
  if (!p) return <div className={`bf-cell ${side}`} />;
  const pending = p.state === "notStarted";
  const playing = p.state === "playing";
  const kickoff = p.fixtures[0]?.kickoff;
  const width = pending ? undefined : Math.max(28, (p.contribution / max) * 150);
  const bar = (
    <span
      className={`bf-bar${pending ? " pending" : p.contribution === 0 ? " zero" : ""}${playing ? " playing" : ""}`}
      style={width ? { width } : undefined}
      title={pending ? "Not played yet" : `${p.contribution} points${p.multiplier > 1 ? ` (${p.points} × ${p.multiplier})` : ""}`}
    >
      {pending ? (kickoff ? <LocalTime iso={kickoff} opts={KICKOFF} fallback="To play" /> : "To play") : p.contribution}
    </span>
  );
  const scored = p.explain.filter((s) => s.points !== 0);
  const info = (
    <div className="bf-info">
      <div className="bf-name" title={p.name}>
        {side === "me" && <WhatIfToggle playerId={p.playerId} name={p.name} row={`me:${p.playerId}`} />}
        <span className="bf-nm">{p.name}<small>{p.teamShort}</small></span>
        {side === "them" && <WhatIfToggle playerId={p.playerId} name={p.name} row={`them:${p.playerId}`} />}
      </div>
      <details className="bf-meta">
        <summary><span className="bf-fx">{fixtureText(p)}</span><Badges p={p} /></summary>
        <ul>
          {scored.length ? scored.map((s, i) => (
            <li key={i}>{LABELS[s.identifier] ?? s.identifier.replace(/_/g, " ")}: {s.points > 0 ? "+" : ""}{s.points}</li>
          )) : <li>No points yet</li>}
        </ul>
      </details>
    </div>
  );
  return <div className={`bf-cell ${side}`}>{side === "me" ? <>{info}{bar}</> : <>{bar}{info}</>}</div>;
}

function toPlayText(t: { toPlay: number; playing: number }) {
  const left = t.toPlay + t.playing;
  if (left === 0) return "all done";
  return `${left} still to play${t.playing ? ` (${t.playing} on now)` : ""}`;
}

export function CaptainLine({ p }: { p: ScoredPick | undefined }) {
  if (!p) return <span className="muted">No captain points</span>;
  return (
    <span className="num">
      {p.name} {p.points} × {p.multiplier} = <strong>{p.contribution}</strong>
      {p.provisionalBonus > 0 && <small className="muted"> (incl. {p.provisionalBonus} provisional bonus)</small>}
    </span>
  );
}
