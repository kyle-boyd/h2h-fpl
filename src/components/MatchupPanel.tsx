import type { MatchupView } from "@/lib/matchup";
import { positionShort, type ScoredPick, type ScoredTeam } from "@/lib/fpl/score";
import { formatChance } from "@/lib/fpl/sim";
import { summaryLine } from "@/lib/review";
import { voice } from "@/lib/voice";
import LocalTime from "./LocalTime";
import { Pitch, PitchPair, type PitchPlayer } from "./Pitch";
import TeamViewToggle from "./TeamViewToggle";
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
  const v = voice(view.voice);
  // Spectating: always say who is ahead ("Sam leads by 4"), never "Kyle trails by 4".
  const ahead = diff > 0 ? "me" : "them";

  const verdict = diff === 0 ? <b>{finished ? "Draw" : "Level"}</b>
    : v.spectator ? <>{finished ? v.Does(ahead, "won", "won") : v.Does(ahead, "lead", "leads")} by <b>{Math.abs(diff)}</b></>
    : finished
    ? diff > 0 ? <>You won by <b>{diff}</b></> : <>You lost by <b>{-diff}</b></>
    : diff > 0 ? <>You lead by <b>{diff}</b></> : <>You trail by <b>{-diff}</b></>;

  const chips = (t: typeof me) => (t.chip || t.transferCost ? (
    <>
      {t.chip && <span className="badge chip" style={{ marginLeft: 0 }}>{chipName(t.chip)}</span>}
      {t.transferCost > 0 && <span>Hit −{t.transferCost}</span>}
    </>
  ) : null);

  const summary =
    finished && view.review
      ? summaryLine(me, them, g, view.review.kickoff?.winChance ?? null, v)
      : null;

  // Captain on one line under the manager; FPL's own total as a check on the score's hover.
  const capLine = (t: typeof me) => {
    const c = t.picks.find((p) => p.isCaptain);
    return c ? (
      <span className="vs-cap" title={`${c.points} × ${c.multiplier}${c.provisionalBonus ? `, incl. ${c.provisionalBonus} provisional bonus` : ""}`}>
        C {c.name} <b className="num">{c.contribution}</b>
      </span>
    ) : <span className="vs-cap">No captain points</span>;
  };
  const fplCheck = (t: typeof me) =>
    !finished || !t.official ? undefined
      : t.official.matches ? `Matches FPL's own total (${t.official.points} before hits)`
      : `FPL says ${t.official.points}, we have ${t.grossPoints}`;
  const side = (s: typeof m.me, t: typeof me) => ({
    name: s.teamName,
    sub: <>{finished ? s.managerName : <>{s.managerName} · {toPlayText(t)}</>}{capLine(t)}{finished && t.official && !t.official.matches && <span className="warn small">FPL says {t.official.points}, we have {t.grossPoints}</span>}</>,
    chips: chips(t),
    score: t.netPoints,
    scoreNote: fplCheck(t),
  });

  return (
    <>
      <VersusHero
        me={side(m.me, me)}
        them={side(m.them, them)}
        verdict={verdict}
        center={
          !finished && pf ? (
            <span className="winline" title={`Share of 4,000 simulations of the rest of the gameweek that ${v.subj("me")} ${v.spectator ? "wins" : "win"} (draws count half)`}>
              <span className="pct" style={{ color: pf.winChance >= 0.5 ? "var(--me)" : "var(--them)" }}>{formatChance(pf.winChance)}</span>
              <span className="lbl">chance {v.does("me", "win", "wins")}</span>
            </span>
          ) : finished && view.review?.kickoff ? (
            <span className="winline" title="Win chance at the deadline, with the teams as picked">
              <span className="pct" style={{ fontSize: 28 }}>{formatChance(view.review.kickoff.winChance)}</span>
              <span className="lbl">{v.poss("me")} chance at the deadline</span>
            </span>
          ) : null
        }
        axis={{
          left: !finished && pf ? <span title={`Likely range ${pf.me.p10}–${pf.me.p90}`}>Projected <b>{pf.me.mean}</b></span> : finished && view.review?.kickoff ? <>Expected <b>{view.review.kickoff.me.mean}</b></> : null,
          right: !finished && pf ? <span title={`Likely range ${pf.them.p10}–${pf.them.p90}`}>Projected <b>{pf.them.mean}</b></span> : finished && view.review?.kickoff ? <>Expected <b>{view.review.kickoff.them.mean}</b></> : null,
        }}
        summary={summary}
        tags={{ me: v.tag("me"), them: v.tag("them") }}
      />

      {view.timeline && view.timeline.points.length > 0 && <WinTimeline timeline={view.timeline} finished={finished} voice={view.voice} />}

      {!finished && <StillToPlay view={view} />}

      <Differentials view={view} />

      {finished ? (
        <section className="panel" aria-label="Benches">
          <h2>Bench <span>{me.chip === "bboost" || them.chip === "bboost" ? "Bench Boost: all 15 count" : ""}</span></h2>
          <div>
            <BenchLine label={`${v.Poss("me")} bench`} t={me} />
            <BenchLine label={`${v.Poss("them")} bench`} t={them} />
          </div>
        </section>
      ) : (
      <section className="panel" aria-label="Benches">
        <h2>Bench <span>{me.chip === "bboost" || them.chip === "bboost" ? "Bench Boost: all 15 count" : "Does not count unless autosubbed on"}</span></h2>
        <div className="groups">
          <div>
            <div className="group-head" style={{ marginTop: 0 }}><h3>{v.Poss("me")} bench</h3><span className="num muted">{me.benchPoints} pts left</span></div>
            {me.picks.filter((p) => !p.counts).map((p) => <PlayerRow key={p.playerId} p={p} side="bench" />)}
          </div>
          <div>
            <div className="group-head" style={{ marginTop: 0 }}><h3>{v.Poss("them")} bench</h3><span className="num muted">{them.benchPoints} pts left</span></div>
            {them.picks.filter((p) => !p.counts).map((p) => <PlayerRow key={p.playerId} p={p} side="bench" />)}
          </div>
        </div>
      </section>
      )}
    </>
  );
}

/** Finished week: one line per bench (who scored), tap for the full list. */
function BenchLine({ label, t }: { label: string; t: ScoredTeam }) {
  const bench = t.picks.filter((p) => !p.counts);
  const scorers = bench.filter((p) => p.points > 0).sort((a, b) => b.points - a.points);
  return (
    <details className="bench-line">
      <summary>
        <strong>{label}</strong> <span className="num">{t.benchPoints} pts</span>
        <span className="muted small">{scorers.length ? ` · ${scorers.map((p) => `${p.name} ${p.points}`).join(", ")}` : " · nobody scored"}</span>
      </summary>
      {bench.map((p) => <PlayerRow key={p.playerId} p={p} side="bench" />)}
    </details>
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
  const v = voice(view.voice);
  const sharedIds = new Set(g.shared.map((s) => s.mine.playerId));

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
      <h2><span>Differentials decide the week</span><TeamViewToggle /></h2>
      <p className="gap-eq num" aria-label="How the gap adds up">
        <span><b className="me">{onlyMine}</b> only {v.own("me")}</span>
        <span>−</span>
        <span><b className="them">{onlyTheirs}</b> only {v.own("them")}</span>
        {sharedNet !== 0 && <><span>{sharedNet > 0 ? "+" : "−"}</span><span><b>{Math.abs(sharedNet)}</b> captain swing</span></>}
        {hitsNet !== 0 && <><span>{hitsNet > 0 ? "+" : "−"}</span><span><b>{Math.abs(hitsNet)}</b> hits</span></>}
        <span>=</span>
        <span><b className={diff > 0 ? "me" : diff < 0 ? "them" : ""}>{signed(diff)}</b> gap</span>
      </p>
      <div className="tv-list">
      {rows.length ? rows : <p className="muted small">No differentials: both teams are identical.</p>}

      {g.shared.length > 0 && (
        <div className="shared-lane" title="Shared players cancel out">
          <span>Shared:</span>
          {g.shared.map(({ mine, theirs, net }) => (
            <span key={mine.playerId} className={`shared-chip${net !== 0 ? " swing" : ""}`} title={net !== 0 ? "Different multiplier, so this player moves the gap" : "Same player both sides: cancels out"}>
              {mine.name}
              {mine.isCaptain && theirs.isCaptain ? " · C both" : mine.isCaptain ? ` · ${v.poss("me")} C` : theirs.isCaptain ? ` · ${v.poss("them")} C` : ""}
              <b className="num">{mine.contribution === theirs.contribution ? mine.contribution : `${mine.contribution} v ${theirs.contribution}`}</b>
              {net !== 0 && <span className={net > 0 ? "net-pos" : "net-neg"}>{net > 0 ? `+${net} ${v.obj("me")}` : `+${-net} ${v.obj("them")}`}</span>}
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
      </div>
      <PitchPair>
        <Pitch side="me" label={v.tag("me")} players={pitchPlayers(me.picks, sharedIds)} />
        <Pitch side="them" label={v.tag("them")} players={pitchPlayers(them.picks, sharedIds)} />
      </PitchPair>
    </section>
  );
}

// Counting players for the pitch: points once their game has started, the opponent before kickoff.
function pitchPlayers(picks: ScoredPick[], sharedIds: Set<number>): PitchPlayer[] {
  return picks.filter((p) => p.counts).map((p) => {
    const pending = p.state === "notStarted";
    const fx = p.fixtures.map((f) => `${f.opponentShort} (${f.home ? "H" : "A"})`).join(", ");
    return {
      id: p.playerId,
      name: p.name,
      teamShort: p.teamShort,
      position: p.position,
      pts: pending ? (p.fixtures[0]?.opponentShort ?? "–") : String(p.contribution),
      pending,
      captain: p.isCaptain,
      shared: sharedIds.has(p.playerId),
      title: `${p.name} · ${fx || "No game"}${pending ? " · not played yet" : ` · ${p.contribution} pts${p.multiplier > 1 ? ` (${p.points} × ${p.multiplier})` : ""}`}`,
    };
  });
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

