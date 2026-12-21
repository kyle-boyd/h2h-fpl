import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import SavedEntryRedirect from "@/components/SavedEntryRedirect";
import InfoTip from "@/components/InfoTip";
import ThemeToggle from "@/components/ThemeToggle";
import ErrorPanel from "@/components/ErrorPanel";
import FirstLoadSkeleton from "@/components/FirstLoadSkeleton";
import { Suspense } from "react";
import { loadSeason, seasonSeries, type SeasonRow, type SeasonSeries } from "@/lib/season";
import { LuckChart, PositionRace, SeasonTables, YourWeeks } from "@/components/SeasonViz";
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
  const series = seasonSeries(view);
  const mine = me ? series.teams.find((t) => t.id === me.entryId) ?? null : null;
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

      <main className="grid season-grid">
        <aside className="col-left">
          <SeasonTables teams={series.teams} gws={view.gws} leagueId={leagueId} latestGw={view.latestGw} me={entry} />
        </aside>

        <div className="col-middle">
          {view.warnings.map((w) => <p key={w} className="notice">{w}</p>)}
          {me && mine ? (
            <>
              <SeasonHero me={me} series={series.teams} avg={series.avg} gws={view.gws} n={n} />
              {view.gws.length > 0 && <PositionRace teams={series.teams} gws={view.gws} me={mine} />}
              {view.gws.length > 0 && <YourWeeks me={mine} gws={view.gws} avg={series.avg} leagueId={leagueId} />}
            </>
          ) : (
            <p className="notice">Pick your team on any <Link href={viewHref(leagueId, view.latestGw)}>matchup page</Link> to see your own season here.</p>
          )}
        </div>

        <aside className="col-right">
          {me && runInData && <RunInTable data={runInData} leagueId={leagueId} entry={me.entryId} nextGw={view.events.find((e) => Date.parse(e.deadline) > Date.now())?.id ?? null} limit={6} />}
          {view.gws.length > 0 && <LuckChart teams={series.teams} me={entry} />}
        </aside>

        <section className="panel season-matrix" aria-label="Every team, every gameweek">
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

/** The Matchup page's hero, for a whole season: where you stand and the numbers behind it. */
function SeasonHero({ me, series, avg, gws, n }: { me: SeasonRow; series: SeasonSeries[]; avg: number[]; gws: number[]; n: number }) {
  const played = me.won + me.drawn + me.lost;
  const t = series.find((x) => x.id === me.entryId)!;
  const pos = t.pos.at(-1) || me.rank;
  const byTotal = [...series].sort((a, b) => b.pointsFor - a.pointsFor);
  const totalRank = byTotal.findIndex((x) => x.id === me.entryId) + 1;
  const above = series.find((x) => x.pos.at(-1) === pos - 1);
  const below = series.find((x) => x.pos.at(-1) === pos + 1);
  const gap = pos === 1 && below
    ? me.points === below.points ? `Level on points with ${below.name}` : `${me.points - below.points} pt${me.points - below.points === 1 ? "" : "s"} clear of ${below.name}`
    : above ? `${above.points - me.points} pt${above.points - me.points === 1 ? "" : "s"} behind ${above.name}` : null;
  let streak = 0;
  const last = t.res.filter(Boolean).at(-1);
  for (let i = t.res.length - 1; i >= 0 && t.res[i] === last; i--) streak++;
  const streakText = last && streak >= 2 ? `${last === "W" ? "Won" : last === "L" ? "Lost" : "Drawn"} ${streak} in a row` : null;
  const scores = t.scores.filter((s): s is number => s !== null);
  const best = scores.length ? Math.max(...scores) : 0;
  const bestGw = t.scores.indexOf(best);
  const lgAvg = avg.length ? Math.round(avg.reduce((a, b) => a + b, 0) / avg.length) : 0;
  return (
    <section className="panel season-hero" aria-label="Your season">
      <div className="sh-top">
        <div className="sh-pos num" aria-label={`${ordinal(pos)} of ${n}`}>{pos}<sup>{ordinal(pos).slice(-2)}</sup></div>
        <div className="sh-who">
          <span className="tag me">You</span>
          <h1 className="vs-name">{me.name}</h1>
          <p className="vs-sub">
            {me.won}-{me.drawn}-{me.lost} · {me.points} pts{gap && <> · {gap}</>}{streakText && <>. {streakText}</>}.
          </p>
        </div>
      </div>
      {played > 0 && (
        <div className="sh-stats">
          <div><b className="num">{me.pointsFor}</b><span>Total points · {ordinal(totalRank)}</span></div>
          <div><b className="num">{Math.round(me.pointsFor / played)}</b><span>Per week · league {lgAvg}</span></div>
          <div><b className="num">{best}</b><span>Best week · GW {gws[bestGw]}</span></div>
          <div>
            <b className={`num ${me.luck > 0.5 ? "lucky" : me.luck < -0.5 ? "unlucky" : ""}`}>{signed1(me.luck)}</b>
            <span>Luck · wins v expected</span>
          </div>
        </div>
      )}
    </section>
  );
}
