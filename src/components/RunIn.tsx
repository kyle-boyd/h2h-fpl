import Link from "next/link";
import type { RunIn as RunInData, RunInGame } from "@/lib/runin";
import { RECENT_WEEKS } from "@/lib/runin";
import { seasonHref, viewHref } from "@/lib/urls";
import InfoTip from "./InfoTip";
import LinkRow from "./LinkRow";

const ordinal = (n: number) => `${n}${n % 10 === 1 && n !== 11 ? "st" : n % 10 === 2 && n !== 12 ? "nd" : n % 10 === 3 && n !== 13 ? "rd" : "th"}`;
const pct = (x: number) => `${Math.round(x * 100)}%`;

function About({ weeks }: { weeks: number }) {
  return (
    <InfoTip label="How difficulty is judged" align="left">
      Your chance of beating each opponent, from both teams&rsquo; last {Math.min(weeks, RECENT_WEEKS)} scores, toned down
      because a few weeks of scores are noisy. Easier is 58% or more, harder 42% or less. A rough guide: it knows nothing
      about chips, transfers or the real fixtures.
    </InfoTip>
  );
}

/** Difficulty as a chance and a word, never colour alone. */
export function DifficultyPill({ g }: { g: RunInGame }) {
  if (g.chance === null || g.difficulty === null) return <span className="diff-pill none">–</span>;
  return (
    <span className={`diff-pill ${g.difficulty}`} title={`About ${pct(g.chance)} chance of winning, on recent form`}>
      <b className="num">{pct(g.chance)}</b> {g.difficulty}
    </span>
  );
}

function OppSub({ g }: { g: RunInGame }) {
  return (
    <span className="tm-sub">
      {g.oppRank !== null && <span>{ordinal(g.oppRank)}</span>}
      {g.oppAvg !== null && <span>avg {g.oppAvg}</span>}
    </span>
  );
}

/** Prep page: the next few games, with a link to the whole run-in. */
export function RunInStrip({ data, leagueId, entry, after, count = 5 }: { data: RunInData; leagueId: number; entry: number; after: number; count?: number }) {
  // From the week after this one: this week's game has the page's own, fuller projection.
  const games = data.games.filter((g) => g.gw > after).slice(0, count);
  if (!games.length) return null;
  return (
    <section className="panel" aria-label="Your next opponents">
      <h2>
        <span>After GW {after}<About weeks={data.weeks} /></span>
        <Link href={`${seasonHref(leagueId, entry)}#run-in`}>All {data.games.length} →</Link>
      </h2>
      <table className="tbl runin">
        <colgroup><col className="c-gw" /><col /><col className="c-diff" /></colgroup>
        <tbody>
          {games.map((g) => (
            <LinkRow key={g.gw} href={viewHref(leagueId, g.gw, { entry })}>
              <td className="num muted">{g.gw}</td>
              <td className="name" title={`${g.oppName} · ${g.oppManager}`}>
                <Link className="row-link tm-name" href={viewHref(leagueId, g.gw, { entry })}>{g.oppName}</Link>
                <OppSub g={g} />
              </td>
              <td><DifficultyPill g={g} /></td>
            </LinkRow>
          ))}
        </tbody>
      </table>
      {data.myAvg !== null && <p className="small muted runin-foot">Your average over the same weeks: <b className="num">{data.myAvg}</b></p>}
    </section>
  );
}

/** Season page: every game left, with a one-line summary. */
/** `limit` shows only the next few games, with the rest behind "Show all". */
export function RunInTable({ data, leagueId, entry, nextGw, limit }: { data: RunInData; leagueId: number; entry: number; nextGw: number | null; limit?: number }) {
  if (!data.games.length) return null;
  const counts = { easier: 0, even: 0, harder: 0 };
  for (const g of data.games) if (g.difficulty) counts[g.difficulty]++;
  return (
    <section className="panel" id="run-in" aria-label="Your run-in">
      <h2><span>Your run-in · {data.games.length} games left<About weeks={data.weeks} /></span></h2>
      <p className="season-summary">
        {data.expectedWins !== null ? (
          <>
            On recent form, about <strong className="num">{data.expectedWins.toFixed(1)}</strong> wins from {data.games.length}:{" "}
            {counts.easier} easier, {counts.even} even, {counts.harder} harder.
          </>
        ) : (
          "Not enough finished gameweeks yet to judge opponents."
        )}
        {data.myAvg !== null && <> Your recent average: <span className="num">{data.myAvg}</span>.</>}
      </p>
      {(() => {
        const head = limit && data.games.length > limit + 1 ? data.games.slice(0, limit) : data.games;
        const rest = data.games.slice(head.length);
        const rows = (games: RunInData["games"]) => games.map((g) => (
          <LinkRow key={g.gw} href={viewHref(leagueId, g.gw, { entry })} className={g.gw === nextGw ? "this-week" : undefined}>
            <td className="num muted">{g.gw}</td>
            <td className="name" title={`${g.oppName} · ${g.oppManager}`}>
              <Link className="row-link tm-name" href={viewHref(leagueId, g.gw, { entry })}>{g.oppName}</Link>
              <span className="tm-sub">
                {g.oppRank !== null && <span>{ordinal(g.oppRank)}</span>}
                {g.oppAvg !== null && <span>avg {g.oppAvg}</span>}
                {g.gw === nextGw && <span className="this-week-tag">This week · see Prep</span>}
              </span>
            </td>
            <td><DifficultyPill g={g} /></td>
          </LinkRow>
        ));
        const cols = <colgroup><col className="c-gw" /><col /><col className="c-diff" /></colgroup>;
        return (
          <>
            <table className="tbl runin runin-full">
              {cols}
              <thead>
                <tr><th>GW</th><th className="name">{limit ? "Opponent" : "Opponent · position, recent average"}</th><th>{limit ? "Chance" : "Your chance"}</th></tr>
              </thead>
              <tbody>{rows(head)}</tbody>
            </table>
            {rest.length > 0 && (
              <details className="explain runin-more">
                <summary>Show all {data.games.length}</summary>
                <table className="tbl runin runin-full">{cols}<tbody>{rows(rest)}</tbody></table>
              </details>
            )}
          </>
        );
      })()}
    </section>
  );
}

/** A gameweek beyond the next deadline: who you play and how hard they look, and the way to this week's prep. */
export function FutureWeek({ gw, nextGw, game, leagueId, entry }: { gw: number; nextGw: number; game: RunInGame | null; leagueId: number; entry: number | null }) {
  const away = gw - nextGw;
  return (
    <section className="panel future-week">
      <h2>GW {gw}</h2>
      {game && (
        <p className="future-opp">
          <span className="muted">You play</span> <strong>{game.oppName}</strong>
          <OppSub g={game} />
          <DifficultyPill g={game} />
        </p>
      )}
      <p className="muted">
        GW {gw} is {away} gameweek{away === 1 ? "" : "s"} after the next deadline. Projected teams, captain picks and the
        transfer planner are worked out for the next deadline only, once the week before it is known.
      </p>
      <p><Link className="btn" href={viewHref(leagueId, nextGw, { entry })}>Prepare for GW {nextGw}</Link></p>
    </section>
  );
}
