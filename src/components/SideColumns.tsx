import Link from "next/link";
import type { MatchupView, Side } from "@/lib/matchup";
import { viewHref } from "@/lib/urls";
import { CaptainLine, chipName } from "./MatchupPanel";

export function LeagueColumn({ view, entry }: { view: MatchupView; entry: number | null }) {
  const themId = view.matchup?.them.entryId;
  const started = view.autoMode !== "prep";
  const live = view.autoMode === "live";
  return (
    <>
      <section className="panel" aria-label="League table">
        <h2>{view.tableIsLive ? (live ? "Live table" : "Table incl. this week") : "Table"}</h2>
        <table className="tbl">
          <colgroup><col className="c-rank" /><col /><col className="c-wdl" /><col className="c-for" /><col className="c-pts" /></colgroup>
          <thead>
            <tr>
              <th>#</th><th className="name">Team</th>
              <th title="Won-drawn-lost">W-D-L</th><th title="Points scored this season">For</th><th title="League points">Pts</th>
            </tr>
          </thead>
          <tbody>
            {view.table.map((r) => {
              const move = r.rank - r.liveRank;
              const w = r.won + (r.liveResult === "W" ? 1 : 0);
              const d = r.drawn + (r.liveResult === "D" ? 1 : 0);
              const l = r.lost + (r.liveResult === "L" ? 1 : 0);
              return (
                <tr key={r.entryId} className={r.entryId === entry ? "me" : r.entryId === themId ? "them" : undefined}>
                  <td className="num">{r.liveRank}</td>
                  <td className="name" title={`${r.entryName} · ${r.playerName}`}>
                    {move !== 0 && (
                      <span className={move > 0 ? "up" : "down"} aria-label={move > 0 ? `up ${move}` : `down ${-move}`}>
                        {move > 0 ? "▲" : "▼"}{" "}
                      </span>
                    )}
                    {r.entryName}
                    {r.entryId === entry && <span className="small"> (you)</span>}
                    {r.entryId === themId && <span className="small"> (opp)</span>}
                  </td>
                  <td className="num">{w}-{d}-{l}</td>
                  <td className="num">{r.livePointsFor}</td>
                  <td className="num"><strong>{r.livePoints}</strong></td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <p className="small muted">
          {view.tableIsLive
            ? `Includes GW ${view.gw} results${live ? " as they stand now" : ""}. ▲▼ = change vs FPL's saved table.`
            : view.autoMode === "review" ? "FPL's current table (not as it stood in this gameweek)." : "FPL's current table."}
        </p>
      </section>

      <section className="panel" aria-label={`Gameweek ${view.gw} matches`}>
        <h2>GW {view.gw} matches</h2>
        <ul className="fixture-list">
          {view.matches.map((mt) => {
            const mine = mt.entry1.id === entry || mt.entry2.id === entry;
            const w1 = started && mt.live1 > mt.live2;
            const w2 = started && mt.live2 > mt.live1;
            return (
              <li key={mt.id} className={mine ? "mine" : undefined}>
                <span className={`l${w1 ? " won" : ""}`} title={mt.entry1.player}>
                  {mt.entry1.name}
                  {live && <span className="left">{mt.toPlay1} left</span>}
                </span>
                <span className="s num">{started ? `${mt.live1} - ${mt.live2}` : "v"}</span>
                <span className={`r${w2 ? " won" : ""}`} title={mt.entry2.player}>
                  {mt.entry2.name}
                  {live && <span className="left">{mt.toPlay2} left</span>}
                </span>
              </li>
            );
          })}
        </ul>
        {live && <p className="small muted">Live scores after autosubs and hits. &ldquo;Left&rdquo; = players still to play.</p>}
      </section>

      <FormPanel view={view} entry={entry} themId={themId} />
    </>
  );
}

function SideFacts({ side, label, cls, finished }: { side: Side; label: string; cls: "me" | "them"; finished: boolean }) {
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
          {!finished ? (
            <span className="muted">After the gameweek ends</span>
          ) : t.official ? (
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
      <SideFacts side={m.me} label="You" cls="me" finished={view.event.finished} />
      <SideFacts side={m.them} label="Opp" cls="them" finished={view.event.finished} />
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

const RESULT_WORD = { W: "Won", D: "Drew", L: "Lost" } as const;

function FormPanel({ view, entry, themId }: { view: MatchupView; entry: number | null; themId: number | undefined }) {
  const rows = view.form.filter((r) => r.results.length > 0);
  if (rows.length === 0) return null;
  const first = rows[0].results[0]?.gw;
  const last = rows[0].results.at(-1)?.gw;
  return (
    <section className="panel" aria-label="Form">
      <h2>Form{first !== undefined ? ` · GW ${first}${last !== first ? `–${last}` : ""}` : ""}</h2>
      <ul className="form-list">
        {rows.map((r) => (
          <li key={r.entryId} className={r.entryId === entry ? "me" : r.entryId === themId ? "them" : undefined}>
            <span className="name" title={r.name}>
              {r.name}
              {r.entryId === entry && <span className="small"> (you)</span>}
              {r.entryId === themId && <span className="small"> (opp)</span>}
            </span>
            <span className="pills" aria-label={r.results.map((x) => RESULT_WORD[x.result]).join(", ")}>
              {r.results.map((x) => (
                <span
                  key={x.gw}
                  className={`form-pill ${x.result}`}
                  title={`GW ${x.gw}: ${RESULT_WORD[x.result]} ${x.pf}–${x.pa} v ${x.opp}`}
                  aria-hidden="true"
                >
                  {x.result}
                </span>
              ))}
            </span>
            <span className="num avg" title="Average score over these weeks">{r.avg}</span>
          </li>
        ))}
      </ul>
      <p className="small muted">Last 5 results before this gameweek, oldest first. Number = average score.</p>
    </section>
  );
}
