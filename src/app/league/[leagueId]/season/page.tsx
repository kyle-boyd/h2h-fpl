import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import SavedEntryRedirect from "@/components/SavedEntryRedirect";
import InfoTip from "@/components/InfoTip";
import LinkRow from "@/components/LinkRow";
import ThemeToggle from "@/components/ThemeToggle";
import ErrorPanel from "@/components/ErrorPanel";
import FirstLoadSkeleton from "@/components/FirstLoadSkeleton";
import { Suspense } from "react";
import { loadSeason, type SeasonRow } from "@/lib/season";
import { ViewError } from "@/lib/matchup";
import { viewHref } from "@/lib/urls";
import { loadSchedule, RECENT_WEEKS, runIn } from "@/lib/runin";
import { RunInTable } from "@/components/RunIn";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Season · H2H" };

type Params = Promise<{ leagueId: string }>;
type Search = Promise<Record<string, string | string[] | undefined>>;

const signed1 = (n: number) => (n > 0.05 ? `+${n.toFixed(1)}` : n < -0.05 ? `−${Math.abs(n).toFixed(1)}` : "0.0");
const ordinal = (n: number) => `${n}${n % 10 === 1 && n !== 11 ? "st" : n % 10 === 2 && n !== 12 ? "nd" : n % 10 === 3 && n !== 13 ? "rd" : "th"}`;
const RESULT_WORD = { W: "Won", D: "Drew", L: "Lost" } as const;

/** Streams a skeleton at once, so a first visit is never a blank screen. */
export default async function Page({ params, searchParams }: { params: Params; searchParams: Search }) {
  const { leagueId: raw } = await params;
  if (!/^\d+$/.test(raw)) notFound();
  return (
    <Suspense fallback={<FirstLoadSkeleton />}>
      <SeasonPage params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function SeasonPage({ params, searchParams }: { params: Params; searchParams: Search }) {
  const { leagueId: raw } = await params;
  const sp = await searchParams;
  const leagueId = Number(raw);
  const entryRaw = typeof sp.entry === "string" && /^\d+$/.test(sp.entry) ? Number(sp.entry) : null;

  let view;
  // Fetched alongside the season: one request for this team's whole schedule. Never fails the page.
  const schedule = entryRaw !== null ? loadSchedule(leagueId, entryRaw).catch(() => null) : Promise.resolve(null);
  try {
    view = await loadSeason(leagueId);
  } catch (e) {
    if (!(e instanceof ViewError)) console.error(e);
    return (
      <ErrorPanel
        title={e instanceof ViewError && e.kind === "league" ? "League not found" : "Could not load the season"}
        message={e instanceof ViewError ? e.message : "Something went wrong on our side. Trying again usually fixes it."}
        kind={e instanceof ViewError ? e.kind : "unknown"}
        leagueId={e instanceof ViewError && e.kind === "league" ? null : leagueId}
        entry={entryRaw}
        retryHref={`/league/${leagueId}/season${entryRaw ? `?entry=${entryRaw}` : ""}`}
      />
    );
  }
  const me = entryRaw !== null ? view.rows.find((r) => r.entryId === entryRaw) ?? null : null;
  const entry = me?.entryId ?? null;
  const n = view.rows.length;
  const sched = me ? await schedule : null;
  const fromGw = view.events.find((e) => !e.finished)?.id;
  const recentGws = view.gws.slice(-RECENT_WEEKS);
  const runInData = me && sched && fromGw
    ? runIn(
        me.entryId, sched, fromGw,
        new Map(view.rows.map((r) => [r.entryId, recentGws.flatMap((g) => { const c = r.cells.get(g); return c ? [c.pf] : []; })])),
        new Map(view.rows.map((r) => [r.entryId, r.rank])),
      )
    : null;

  return (
    <>
      <header className="topbar">
        <Link className="league" href={viewHref(leagueId, view.latestGw, { entry })}>{view.leagueName}</Link>
        <nav className="seg" aria-label="View">
          <Link href={viewHref(leagueId, view.latestGw, { entry })}>Matchup</Link>
          <Link href="#" aria-current="true">Season</Link>
        </nav>
        <div className="status">
          {view.gws.length ? `GW ${view.gws[0]}–${view.gws.at(-1)}` : "No finished gameweeks yet"}
          {view.liveGw && ` · GW ${view.liveGw} in progress`}
          <ThemeToggle />
        </div>
      </header>
      {entryRaw === null && <SavedEntryRedirect leagueId={leagueId} validIds={view.rows.map((r) => r.entryId)} />}

      <main className="season">
        {view.warnings.map((w) => <p key={w} className="notice">{w}</p>)}

        {me ? (
          <>
            {runInData && <RunInTable data={runInData} leagueId={leagueId} entry={me.entryId} nextGw={view.events.find((e) => Date.parse(e.deadline) > Date.now())?.id ?? null} />}
            <MySeason me={me} gws={view.gws} leagueId={leagueId} n={n} />
          </>
        ) : (
          <p className="notice">Pick your team on any <Link href={viewHref(leagueId, view.latestGw)}>matchup page</Link> to see your own season here.</p>
        )}

        <section className="panel" aria-label="Every team, every gameweek">
          <h2>
            <span>
              Every team, every gameweek
              <InfoTip label="How to read this table" align="left">
                Each cell: result and points scored; click one for that matchup. Sorted by FPL&apos;s current table.
                Exp W: wins expected if each week&apos;s score had played every other team. Luck: real wins minus expected wins.
              </InfoTip>
            </span>
          </h2>
          <div className="matrix-wrap">
            <table className="matrix">
              <thead>
                <tr>
                  <th className="team">Team</th>
                  {view.gws.map((gw) => (
                    <th key={gw} className="gw"><Link href={viewHref(leagueId, gw, { entry })}>{gw}</Link></th>
                  ))}
                  <th title="Won-drawn-lost">W-D-L</th>
                  <th title="League points">Pts</th>
                  <th title="Points scored">For</th>
                  <th title="Wins expected from your scores if you had played every team each week">Exp W</th>
                  <th title="Actual wins (draws half) minus expected wins. Positive = lucky with opponents.">Luck</th>
                </tr>
              </thead>
              <tbody>
                {view.rows.map((r) => (
                  <tr key={r.entryId} className={r.entryId === entry ? "me" : undefined}>
                    <th className="team" scope="row" title={r.player}>
                      <span className="num muted">{r.rank}</span> {r.name}
                    </th>
                    {view.gws.map((gw) => {
                      const c = r.cells.get(gw);
                      if (!c) return <td key={gw} className="cell none">–</td>;
                      return (
                        <td key={gw} className={`cell ${c.result}`}>
                          <Link
                            href={viewHref(leagueId, gw, { entry: r.entryId, me: entry })}
                            title={`GW ${gw}: ${RESULT_WORD[c.result]} ${c.pf}–${c.pa} v ${c.oppName}. ${ordinal(c.weekRank)} highest score of ${n}. ${ordinal(c.position)} after this week.`}
                          >
                            <span className="res">{c.result}</span>
                            <span className="pts num">{c.pf}</span>
                          </Link>
                        </td>
                      );
                    })}
                    <td className="num">{r.won}-{r.drawn}-{r.lost}</td>
                    <td className="num"><strong>{r.points}</strong></td>
                    <td className="num">{r.pointsFor}</td>
                    <td className="num">{r.expectedWins.toFixed(1)}</td>
                    <td className={`num ${r.luck > 0.5 ? "lucky" : r.luck < -0.5 ? "unlucky" : ""}`}>{signed1(r.luck)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </main>
    </>
  );
}

function MySeason({ me, gws, leagueId, n }: { me: SeasonRow; gws: number[]; leagueId: number; n: number }) {
  const played = me.won + me.drawn + me.lost;
  const luckText =
    Math.abs(me.luck) < 0.5
      ? "Your record is about what your scores deserve."
      : me.luck > 0
        ? `You have about ${me.luck.toFixed(1)} more wins than your scores deserve: lucky with opponents.`
        : `You have about ${Math.abs(me.luck).toFixed(1)} fewer wins than your scores deserve: unlucky with opponents.`;
  const avgFor = played ? Math.round(me.pointsFor / played) : 0;
  const avgAgainst = played ? Math.round(me.pointsAgainst / played) : 0;
  return (
    <section className="panel" aria-label="Your season">
      <h2><span>Your season · {me.name}<InfoTip label="About this table" align="left">Tap a week to open its review.</InfoTip></span></h2>
      <p className="season-summary">
        <strong className="num">{me.won}-{me.drawn}-{me.lost}</strong>, {ordinal(me.rank)} of {n}. Average{" "}
        <span className="num">{avgFor}</span> scored, <span className="num">{avgAgainst}</span> against. {luckText}
      </p>
      <div className="matrix-wrap">
        <table className="tbl my-season">
          <thead>
            <tr>
              <th>GW</th><th className="name">Opponent</th><th>Score</th><th>Result</th>
              <th title="Where your score ranked in the league that week">Week rank</th>
              <th title="League position after that gameweek">Position</th>
            </tr>
          </thead>
          <tbody>
            {[...gws].reverse().map((gw) => {
              const c = me.cells.get(gw);
              if (!c) return null;
              const prev = me.cells.get(gw - 1)?.position;
              const move = prev ? prev - c.position : 0;
              return (
                <LinkRow key={gw} href={viewHref(leagueId, gw, { entry: me.entryId })}>
                  <td className="num">{gw}</td>
                  <td className="name"><Link className="row-link" href={viewHref(leagueId, gw, { entry: me.entryId })}>{c.oppName}</Link></td>
                  <td className="num">{c.pf}–{c.pa}</td>
                  <td><span className={`res-pill ${c.result}`}>{RESULT_WORD[c.result]}</span></td>
                  <td className="num">{ordinal(c.weekRank)}</td>
                  <td className="num">
                    {ordinal(c.position)}
                    {move !== 0 && <span className={move > 0 ? "up" : "down"} aria-label={move > 0 ? `up ${move}` : `down ${-move}`}> {move > 0 ? "▲" : "▼"}</span>}
                  </td>
                </LinkRow>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
