import Link from "next/link";
import type { MatchupView, Side } from "@/lib/matchup";
import { matchupHref, viewHref, type ModeParam } from "@/lib/urls";
import { voice } from "@/lib/voice";
import LinkRow from "./LinkRow";
import { CaptainLine, chipName } from "./MatchupPanel";

/**
 * `entry` is the team on the left of the matchup being shown; `viewer` is the person's own team (the same unless they
 * are looking at someone else's matchup). Each match in the gameweek list links to that matchup.
 */
export function LeagueColumn({ view, entry, viewer = entry, mode = null }: { view: MatchupView; entry: number | null; viewer?: number | null; mode?: ModeParam | null }) {
  const v = voice(view.voice);
  const themId = view.matchup?.them.entryId;
  const started = view.autoMode !== "prep";
  const live = view.autoMode === "live";
  const formById = new Map(view.form.map((f) => [f.entryId, f.results]));
  // Each team in the table links to its matchup this week, with that team on the left.
  const viewerOpp = view.matches.find((mt) => mt.entry1.id === viewer || mt.entry2.id === viewer);
  const teamHref = (id: number) =>
    id === viewer || (viewerOpp && (viewerOpp.entry1.id === id || viewerOpp.entry2.id === id))
      ? viewHref(view.leagueId, view.gw, { entry: viewer, mode })
      : viewHref(view.leagueId, view.gw, { entry: id, me: viewer, mode });
  return (
    <>
      <section className="panel" aria-label="League table">
        <h2>{view.tableIsLive ? (live ? "Live table" : "Table incl. this week") : "Table"}</h2>
        <table className="tbl">
          <colgroup><col className="c-rank" /><col /><col className="c-form" /><col className="c-pts" /></colgroup>
          <thead>
            <tr>
              <th>#</th><th className="name">Team</th>
              <th className="name" title="Last 5 results before this gameweek, oldest first">Form</th>
              <th title="League points">Pts</th>
            </tr>
          </thead>
          <tbody>
            {view.table.map((r) => {
              const move = r.rank - r.liveRank;
              const w = r.won + (r.liveResult === "W" ? 1 : 0);
              const d = r.drawn + (r.liveResult === "D" ? 1 : 0);
              const l = r.lost + (r.liveResult === "L" ? 1 : 0);
              const form = formById.get(r.entryId) ?? [];
              return (
                <LinkRow key={r.entryId} href={teamHref(r.entryId)} className={r.entryId === entry ? "me" : r.entryId === themId ? "them" : undefined}>
                  <td className="num">{r.liveRank}</td>
                  <td className="name" title={`${r.entryName} · ${r.playerName} · ${w}-${d}-${l} · ${r.livePointsFor} points scored`}>
                    <Link className="row-link" href={teamHref(r.entryId)}>
                    {move !== 0 && (
                      <span className={move > 0 ? "up" : "down"} aria-label={move > 0 ? `up ${move}` : `down ${-move}`}>
                        {move > 0 ? "▲" : "▼"}{" "}
                      </span>
                    )}
                    {r.entryName}
                    </Link>
                    {!v.spectator && r.entryId === entry && <span className="sr-only"> (you)</span>}
                    {!v.spectator && r.entryId === themId && <span className="sr-only"> (opponent)</span>}
                  </td>
                  <td className="form">
                    <span className="form-pills" aria-label={form.map((x) => RESULT_WORD[x.result]).join(", ") || "No results yet"}>
                      {form.map((x) => (
                        <span key={x.gw} className={`form-pill ${x.result}`} aria-hidden="true" title={`GW ${x.gw}: ${RESULT_WORD[x.result]} ${x.pf}–${x.pa} v ${x.opp}`}>
                          {x.result}
                        </span>
                      ))}
                    </span>
                  </td>
                  <td className="num pts">{r.livePoints}</td>
                </LinkRow>
              );
            })}
          </tbody>
        </table>
        <p className="small muted">
          {view.tableIsLive
            ? `Includes GW ${view.gw} results${live ? " as they stand now" : ""}. ▲▼ = change vs FPL's saved table.`
            : view.autoMode === "review" ? "FPL's current table (not as it stood in this gameweek)." : "FPL's current table."}{" "}
          Tap a team to open its matchup; hover for W-D-L and points scored.
        </p>
      </section>

      <section className="panel" aria-label={`Gameweek ${view.gw} matches`}>
        <h2>GW {view.gw} matches <span>Tap to open</span></h2>
        <ul className="fixture-list">
          {view.matches.map((mt) => {
            const mine = mt.entry1.id === entry || mt.entry2.id === entry;
            const w1 = started && mt.live1 > mt.live2;
            const w2 = started && mt.live2 > mt.live1;
            const { hasViewer, href } = matchupHref(view.leagueId, view.gw, mt, viewer ?? null, mode);
            return (
              <li key={mt.id} className={mine ? "mine" : undefined}>
                <Link className="fx-row" href={href} aria-current={mine ? "page" : undefined} aria-label={`${mt.entry1.name} v ${mt.entry2.name}${hasViewer ? " (your match)" : ""}`}>
                <span className={`l${w1 ? " won" : ""}`} title={mt.entry1.player}>
                  {mt.entry1.name}
                  {live && <span className="left">{mt.toPlay1} left</span>}
                </span>
                <span className="s num">{started ? `${mt.live1} - ${mt.live2}` : "v"}</span>
                <span className={`r${w2 ? " won" : ""}`} title={mt.entry2.player}>
                  {mt.entry2.name}
                  {live && <span className="left">{mt.toPlay2} left</span>}
                </span>
                </Link>
              </li>
            );
          })}
        </ul>
        {live && <p className="small muted">Live scores after autosubs and hits. &ldquo;Left&rdquo; = players still to play.</p>}
      </section>

    </>
  );
}

function SideFacts({ side, label, cls, finished }: { side: Side; label: string; cls: "me" | "them"; finished: boolean }) {
  const t = side.team!;
  const cap = t.picks.find((p) => p.isCaptain);
  const name = (id: number) => t.picks.find((p) => p.playerId === id)?.name ?? `#${id}`;
  return (
    <>
      <h3><span className={`tag ${cls}`}>{label}</span> {side.teamName}</h3>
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
      <SideFacts side={m.me} label={voice(view.voice).shortTag("me")} cls="me" finished={view.event.finished} />
      <SideFacts side={m.them} label={voice(view.voice).shortTag("them")} cls="them" finished={view.event.finished} />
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
