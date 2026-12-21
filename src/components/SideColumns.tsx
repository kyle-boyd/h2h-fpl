import Link from "next/link";
import type { MatchupView } from "@/lib/matchup";
import { matchupHref, viewHref, type ModeParam } from "@/lib/urls";
import { voice } from "@/lib/voice";
import InfoTip from "./InfoTip";
import { formatChance } from "@/lib/fpl/sim";
import LinkRow from "./LinkRow";

/**
 * `entry` is the team on the left of the matchup being shown; `viewer` is the person's own team (the same unless they
 * are looking at someone else's matchup). Each match in the gameweek list links to that matchup.
 */
export function LeagueColumn({ view, entry, viewer = entry, mode = null }: { view: MatchupView; entry: number | null; viewer?: number | null; mode?: ModeParam | null }) {
  const v = voice(view.voice);
  const themId = view.matchup?.them.entryId;
  const started = view.autoMode !== "prep";
  const live = view.autoMode === "live";
  // A gameweek after the next one to be played: the table can only be today's.
  const future = view.events.some((e) => !e.finished && e.id < view.gw);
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
        <h2>
          <span>
            {view.tableIsLive ? (live ? "Live table" : `Table after GW ${view.gw}`) : future ? "Table now" : `Table before GW ${view.gw}`}
            <InfoTip label="About this table" align="left">
              {view.tableIsLive
                ? live
                  ? `Includes GW ${view.gw} results as they stand now. ▲▼ = places moved this week.`
                  : `The table as it stood once GW ${view.gw} finished. ▲▼ = places moved that week.`
                : future ? `Standings today. GW ${view.gw} is still to come.` : `The table going into GW ${view.gw}.`}{" "}
              Under each team: places moved, won-drawn-lost, and points scored (the tiebreak). Form = recent results before
              this gameweek, oldest first. Tap a team to open its matchup.
            </InfoTip>
          </span>
        </h2>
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
                  <td className="name" title={`${r.entryName} · ${r.playerName}`}>
                    <Link className="row-link tm-name" href={teamHref(r.entryId)}>{r.entryName}</Link>
                    <span className="tm-sub">
                      {move !== 0 && r.played > 0 && (
                        <span className={move > 0 ? "up" : "down"} aria-label={move > 0 ? `up ${move}` : `down ${-move}`}>
                          {move > 0 ? "▲" : "▼"}{Math.abs(move)}
                        </span>
                      )}
                      <span aria-label={`${w} won, ${d} drawn, ${l} lost`}>{w}-{d}-{l}</span>
                      <span>{r.livePointsFor} pts</span>
                    </span>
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
      </section>

      <section className="panel" aria-label={`Gameweek ${view.gw} matches`}>
        <h2>
          <span>
            GW {view.gw} matches
            {(live || view.odds) && (
              <InfoTip label="About these scores" align="left">
                {live && <>Live scores after autosubs and hits. &ldquo;Left&rdquo; = players still to play. </>}
                {view.odds && (live
                  ? <>&rarr; is the projected final; the percentage is each team&rsquo;s chance of winning from here (draws split).</>
                  : <>Projected scores (in grey) and each team&rsquo;s chance of winning, from every team&rsquo;s last gameweek line-up. Your own match matches your Prep page before any plan changes.</>)}
              </InfoTip>
            )}
          </span>
          <span>Tap to open</span>
        </h2>
        <ul className="fixture-list">
          {view.matches.map((mt) => {
            const mine = mt.entry1.id === entry || mt.entry2.id === entry;
            const w1 = started && mt.live1 > mt.live2;
            const w2 = started && mt.live2 > mt.live1;
            const { hasViewer, href } = matchupHref(view.leagueId, view.gw, mt, viewer ?? null, mode);
            return (
              <li key={mt.id} className={mine ? "mine" : undefined}>
                <Link className="fx-row" href={href} aria-current={mine ? "page" : undefined} aria-label={`${mt.entry1.name}${started ? ` ${mt.live1}` : ""} v ${mt.entry2.name}${started ? ` ${mt.live2}` : ""}${hasViewer ? " (your match)" : ""}`}>
                  {([[mt.entry1, mt.live1, mt.toPlay1, w1, 1], [mt.entry2, mt.live2, mt.toPlay2, w2, 2]] as const).map(([e, pts, left, won, k]) => {
                    const o = view.odds?.[mt.id];
                    const proj = o ? (k === 1 ? o.p1 : o.p2) : null;
                    const win = o ? (k === 1 ? o.win1 : o.win2) : null;
                    const fav = win !== null && win > 0.5;
                    return (
                      <span key={k} className={`fx-side${won ? " won" : ""}`} aria-hidden="true">
                        <span className="fx-team" title={`${e.name} · ${e.player}`}>{e.name}</span>
                        {live && <span className="left">{left} left</span>}
                        {win !== null && (
                          <span className={`fx-odds${fav ? " fav" : ""}`}>
                            {live && proj !== null && left > 0 && <>&rarr;{proj} · </>}{formatChance(win)}
                          </span>
                        )}
                        <span className={`fx-pts num${!started && proj !== null ? " proj" : ""}`}>{started ? pts : proj ?? ""}</span>
                      </span>
                    );
                  })}
                </Link>
              </li>
            );
          })}
        </ul>
      </section>

    </>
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
