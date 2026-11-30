import Link from "next/link";
import type { MatchupView, Side } from "@/lib/matchup";
import { viewHref } from "@/lib/urls";
import { CaptainLine, chipName } from "./MatchupPanel";

export function LeagueColumn({ view, entry }: { view: MatchupView; entry: number | null }) {
  const themId = view.matchup?.them.entryId;
  return (
    <>
      <section className="panel" aria-label="League table">
        <h2>Table</h2>
        <table className="tbl">
          <colgroup><col className="c-rank" /><col /><col className="c-wdl" /><col className="c-for" /><col className="c-pts" /></colgroup>
          <thead>
            <tr>
              <th>#</th><th className="name">Team</th>
              <th title="Won-drawn-lost">W-D-L</th><th title="Points scored this season">For</th><th title="League points">Pts</th>
            </tr>
          </thead>
          <tbody>
            {view.standings.map((r) => (
              <tr key={r.entryId} className={r.entryId === entry ? "me" : r.entryId === themId ? "them" : undefined}>
                <td className="num">{r.rank}</td>
                <td className="name" title={`${r.entryName} · ${r.playerName}`}>
                  {r.entryName}
                  {r.entryId === entry && <span className="sr-label small"> (you)</span>}
                  {r.entryId === themId && <span className="sr-label small"> (opp)</span>}
                </td>
                <td className="num">{r.won}-{r.drawn}-{r.lost}</td>
                <td className="num">{r.pointsFor}</td>
                <td className="num"><strong>{r.points}</strong></td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="small muted">Table as of the latest FPL update. Live table arrives in step 2.</p>
      </section>

      <section className="panel" aria-label={`Gameweek ${view.gw} matches`}>
        <h2>GW {view.gw} matches</h2>
        <ul className="fixture-list">
          {view.matches.map((mt) => {
            const mine = mt.entry1.id === entry || mt.entry2.id === entry;
            const started = view.autoMode !== "prep";
            const w1 = started && mt.entry1.points > mt.entry2.points;
            const w2 = started && mt.entry2.points > mt.entry1.points;
            return (
              <li key={mt.id} className={mine ? "mine" : undefined}>
                <span className={`l${w1 ? " won" : ""}`} title={mt.entry1.player}>{mt.entry1.name}</span>
                <span className="s num">
                  {started ? `${mt.entry1.points} - ${mt.entry2.points}` : "v"}
                </span>
                <span className={`r${w2 ? " won" : ""}`} title={mt.entry2.player}>{mt.entry2.name}</span>
              </li>
            );
          })}
        </ul>
        {view.autoMode === "live" && (
          <p className="small muted">Other matches show FPL&apos;s last saved scores, not live. Live scores arrive in step 2.</p>
        )}
      </section>
    </>
  );
}

function SideFacts({ side, label, cls }: { side: Side; label: string; cls: "me" | "them" }) {
  const t = side.team!;
  const cap = t.picks.find((p) => p.isCaptain);
  const name = (id: number) => t.picks.find((p) => p.playerId === id)?.name ?? `#${id}`;
  return (
    <>
      <h3><span className={`tag ${cls}`} style={{ padding: "1px 6px", borderRadius: 4, color: "#fff", background: `var(--${cls})` }}>{label}</span> {side.teamName}</h3>
      <ul className="facts">
        <li><span>Captain</span><CaptainLine p={cap} /></li>
        {t.captainNote && <li className="small">{t.captainNote}</li>}
        <li><span>Chip</span><span>{t.chip ? chipName(t.chip) : "None"}</span></li>
        <li><span>Hit</span><span className={t.transferCost ? "warn num" : "num"}>{t.transferCost ? `−${t.transferCost}` : "None"}</span></li>
        <li>
          <span>Autosubs</span>
          <span style={{ textAlign: "right" }}>
            {t.autoSubs.length === 0 ? "None" : t.autoSubs.map((s) => (
              <div key={s.out}>{name(s.in)} on for {name(s.out)}</div>
            ))}
          </span>
        </li>
        <li><span>Left on bench</span><span className="num">{t.benchPoints} pts</span></li>
        <li>
          <span>Check vs FPL</span>
          {t.official ? (
            t.official.matches ? (
              <span className="ok">Matches FPL ({t.official.points})</span>
            ) : (
              <span className="warn">FPL says {t.official.points}, we have {t.grossPoints}</span>
            )
          ) : (
            <span className="muted">No FPL total yet</span>
          )}
        </li>
      </ul>
    </>
  );
}

export function ScoreFacts({ view }: { view: MatchupView }) {
  const m = view.matchup!;
  return (
    <section className="panel" aria-label="How the score is built">
      <h2>How the score is built</h2>
      <SideFacts side={m.me} label="You" cls="me" />
      <SideFacts side={m.them} label="Opp" cls="them" />
      <p className="small muted">
        Score = players on the pitch (after autosubs) + captain bonus − hits.
        Points before hits are checked against FPL&apos;s own total.
      </p>
    </section>
  );
}

export function SwitchTeamLink({ view }: { view: MatchupView }) {
  return (
    <p className="small muted" style={{ textAlign: "center" }}>
      Not your team?{" "}
      <Link href={`${viewHref(view.leagueId, view.gw)}?pick=1`}>Switch team</Link>
    </p>
  );
}
