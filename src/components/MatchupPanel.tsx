import type { MatchupView } from "@/lib/matchup";
import { positionShort, type ScoredPick } from "@/lib/fpl/score";
import { formatChance } from "@/lib/fpl/sim";
import PlayerRow, { Badges } from "./PlayerRow";
import StillToPlay from "./StillToPlay";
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

export default function MatchupPanel({ view, finished }: { view: MatchupView; finished: boolean }) {
  const m = view.matchup!;
  const me = m.me.team!;
  const them = m.them.team!;
  const g = m.groups!;
  const diff = me.netPoints - them.netPoints;

  const result = finished
    ? diff > 0 ? "You won" : diff < 0 ? "You lost" : "Draw"
    : diff > 0 ? "You lead" : diff < 0 ? "You trail" : "Level";

  const onlyMine = sum(g.onlyMine);
  const onlyTheirs = sum(g.onlyTheirs);
  const sharedNet = g.shared.reduce((s, x) => s + x.net, 0);
  const hitsNet = them.transferCost - me.transferCost;

  const myBench = me.picks.filter((p) => !p.counts);
  const theirBench = them.picks.filter((p) => !p.counts);

  return (
    <>
      <section className="panel" aria-label="Score">
        <div className="hero">
          <div className="side me">
            <span className="tag me">You</span>
            <span className="team">{m.me.teamName}</span>
            <span className="muted">{m.me.managerName}</span>
            <span className="score num">{me.netPoints}</span>
            {!finished && <span className="toplay">{toPlayText(me)}</span>}
            {!finished && view.projectedFinal && (
              <span className="projected num" title="Simulated from each remaining player's chances given the current game state. Range = 80% of outcomes.">
                Projected final {view.projectedFinal.me.mean}{" "}
                <span className="muted">({view.projectedFinal.me.p10}–{view.projectedFinal.me.p90})</span>
              </span>
            )}
            <span className="extra">
              {me.transferCost > 0 && <>Hit −{me.transferCost} · </>}
              {me.chip && <span className="badge chip">{chipName(me.chip)}</span>}
            </span>
          </div>
          <div className="mid">
            <div className="result">{result}</div>
            <div className="gap num">{diff === 0 ? "Level on points" : `by ${Math.abs(diff)}`}</div>
            {!finished && view.projectedFinal && (
              <div className="winchance num" title="Share of 4,000 simulations of the rest of the gameweek that you win (draws count half)">
                <strong>{formatChance(view.projectedFinal.winChance)}</strong> chance you win
              </div>
            )}
          </div>
          <div className="side them">
            <span className="tag them">Opponent</span>
            <span className="team">{m.them.teamName}</span>
            <span className="muted">{m.them.managerName}</span>
            <span className="score num">{them.netPoints}</span>
            {!finished && <span className="toplay">{toPlayText(them)}</span>}
            {!finished && view.projectedFinal && (
              <span className="projected num" title="Simulated from each remaining player's chances given the current game state. Range = 80% of outcomes.">
                Projected final {view.projectedFinal.them.mean}{" "}
                <span className="muted">({view.projectedFinal.them.p10}–{view.projectedFinal.them.p90})</span>
              </span>
            )}
            <span className="extra">
              {them.chip && <span className="badge chip">{chipName(them.chip)}</span>}
              {them.transferCost > 0 && <> · Hit −{them.transferCost}</>}
            </span>
          </div>
        </div>
      </section>

      {!finished && <StillToPlay view={view} />}

      <section className="panel" aria-label="Where the gap comes from">
        <h2>Where the gap comes from</h2>
        <ul className="facts">
          <li><span>Players only you have</span><span className={`num ${onlyMine ? "net-pos" : ""}`}>{onlyMine ? `+${onlyMine}` : "0"}</span></li>
          <li><span>Players only they have</span><span className={`num ${onlyTheirs ? "net-neg" : ""}`}>{onlyTheirs ? `−${onlyTheirs}` : "0"}</span></li>
          <li>
            <span>Shared players {sharedNet !== 0 ? "(captain swing)" : "(cancel out)"}</span>
            <span className={`num ${sharedNet > 0 ? "net-pos" : sharedNet < 0 ? "net-neg" : ""}`}>{signed(sharedNet)}</span>
          </li>
          {hitsNet !== 0 && (
            <li><span>Hits</span><span className={`num ${hitsNet > 0 ? "net-pos" : "net-neg"}`}>{signed(hitsNet)}</span></li>
          )}
          <li><strong>Gap</strong><strong className={`num ${diff > 0 ? "net-pos" : diff < 0 ? "net-neg" : ""}`}>{signed(diff)}</strong></li>
        </ul>
      </section>

      <section className="panel" aria-label="Differentials">
        <h2>Differentials decide the week</h2>
        <div className="groups">
          <div>
            <div className="group-head">
              <h3 style={{ color: "var(--me)" }}>Only yours</h3>
              <span className="sum num" style={{ color: "var(--me)" }}>{onlyMine} pts</span>
            </div>
            {g.onlyMine.map((p) => <PlayerRow key={p.playerId} p={p} side="me" />)}
            {g.onlyMine.length === 0 && <p className="muted small">None</p>}
          </div>
          <div>
            <div className="group-head">
              <h3 style={{ color: "var(--them)" }}>Only theirs</h3>
              <span className="sum num" style={{ color: "var(--them)" }}>{onlyTheirs} pts</span>
            </div>
            {g.onlyTheirs.map((p) => <PlayerRow key={p.playerId} p={p} side="them" />)}
            {g.onlyTheirs.length === 0 && <p className="muted small">None</p>}
          </div>
        </div>

        <div className="group-head">
          <h3>Shared ({g.shared.length})</h3>
          <span className="small muted">Same player both sides. Only a different multiplier moves the gap.</span>
        </div>
        {g.shared.length > 0 && (
          <div className="shared-row shared-head" aria-hidden="true">
            <span />
            <span>Player</span>
            <span className="c">You</span>
            <span className="c">Them</span>
            <span className="c">Gap</span>
          </div>
        )}
        {g.shared.map(({ mine, theirs, net }) => (
          <div key={mine.playerId} className={`shared-row${net !== 0 ? " swing" : ""}`}>
            <span className="small">{positionShort(mine.position)}</span>
            <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {mine.name} <span className="small muted">{mine.teamShort}</span>
              {mine.isCaptain && <span className="badge" title="Your captain">You C</span>}
              {theirs.isCaptain && <span className="badge" title="Their captain">Their C</span>}
              <WhatIfToggle playerId={mine.playerId} name={mine.name} row={`shared:${mine.playerId}`} />
            </span>
            <span className="c num">{mine.contribution}</span>
            <span className="c num">{theirs.contribution}</span>
            <span className={`c num ${net > 0 ? "net-pos" : net < 0 ? "net-neg" : ""}`}>{signed(net)}</span>
            <WhatIfDrawer playerId={mine.playerId} row={`shared:${mine.playerId}`} />
          </div>
        ))}
        {g.shared.length === 0 && <p className="muted small">No players in common.</p>}
      </section>

      <section className="panel" aria-label="Benches">
        <h2>Bench (does not count{me.chip === "bboost" || them.chip === "bboost" ? " unless Bench Boost" : ""})</h2>
        <div className="groups">
          <div>
            <div className="group-head"><h3>Your bench</h3><span className="num muted">{me.benchPoints} pts left</span></div>
            {myBench.map((p) => <PlayerRow key={p.playerId} p={p} side="bench" />)}
            {me.chip === "bboost" && <p className="small muted">Bench Boost: all 15 count.</p>}
          </div>
          <div>
            <div className="group-head"><h3>Their bench</h3><span className="num muted">{them.benchPoints} pts left</span></div>
            {theirBench.map((p) => <PlayerRow key={p.playerId} p={p} side="bench" />)}
            {them.chip === "bboost" && <p className="small muted">Bench Boost: all 15 count.</p>}
          </div>
        </div>
      </section>
    </>
  );
}

function toPlayText(t: { toPlay: number; playing: number }) {
  const left = t.toPlay + t.playing;
  if (left === 0) return "All players done";
  return `${left} still to play${t.playing ? ` (${t.playing} on now)` : ""}`;
}

export function CaptainLine({ p }: { p: ScoredPick | undefined }) {
  if (!p) return <span className="muted">No captain points</span>;
  return (
    <span className="num">
      {p.name} <Badges p={p} showCaptaincy={false} /> {p.points} × {p.multiplier} = <strong>{p.contribution}</strong>
    </span>
  );
}
