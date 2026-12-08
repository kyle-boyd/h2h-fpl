import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import EntryPicker from "@/components/EntryPicker";
import MatchupPanel from "@/components/MatchupPanel";
import { LeagueColumn, SwitchTeamLink } from "@/components/SideColumns";
import PrepView from "@/components/PrepView";
import ReviewSummary from "@/components/ReviewSummary";
import TopBar from "@/components/TopBar";
import ErrorPanel from "@/components/ErrorPanel";
import FirstLoadSkeleton from "@/components/FirstLoadSkeleton";
import { Suspense } from "react";
import { WhatIfProvider, WhatIfSummary } from "@/components/WhatIf";
import { loadMatchup, noteVisit, ViewError, warmPages, type MatchupView } from "@/lib/matchup";
import { after } from "next/server";
import { matchupHref, viewHref, type ModeParam } from "@/lib/urls";
import MatchupSelect from "@/components/MatchupSelect";
import { spectatorVoice } from "@/lib/voice";
import { withTiming, type Timing } from "@/lib/timing";
import TimingReadout from "@/components/TimingReadout";

export const dynamic = "force-dynamic";
// Room for after(): warming a finished week's other reviews takes several seconds once the page is sent.
export const maxDuration = 60;

type Params = Promise<{ leagueId: string; gw: string }>;
type Search = Promise<Record<string, string | string[] | undefined>>;

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const posInt = (v: string | undefined) => (v && /^\d+$/.test(v) ? Number(v) : null);

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { gw } = await params;
  return { title: `GW ${gw} · H2H Matchup` };
}

/**
 * The page shell streams at once with a skeleton, so a first visit never shows a blank screen while the matchup
 * is worked out. (Moving between pages inside the app keeps the old page and shows NavPending's skeleton instead.)
 */
export default async function Page({ params, searchParams }: { params: Params; searchParams: Search }) {
  const { leagueId: lRaw, gw: gwRaw } = await params;
  if (!posInt(lRaw) || !posInt(gwRaw)) notFound();
  return (
    <Suspense fallback={<FirstLoadSkeleton />}>
      <MatchupPage params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function MatchupPage({ params, searchParams }: { params: Params; searchParams: Search }) {
  const { leagueId: lRaw, gw: gwRaw } = await params;
  const sp = await searchParams;
  const leagueId = posInt(lRaw)!;
  const gw = posInt(gwRaw)!;
  const entry = posInt(one(sp.entry));
  const modeParam = one(sp.mode);
  const forcePick = one(sp.pick) === "1";

  noteVisit();
  let view: MatchupView;
  let timing: Timing;
  try {
    [view, timing] = await withTiming(() => loadMatchup(leagueId, gw, entry));
  } catch (e) {
    if (!(e instanceof ViewError)) console.error(e);
    const qs = new URLSearchParams(Object.entries(sp).flatMap(([k, v]) => (typeof v === "string" ? [[k, v]] : [])));
    return (
      <ErrorPanel
        title={e instanceof ViewError && e.kind === "gw" ? "That gameweek does not exist" : e instanceof ViewError && e.kind === "league" ? "League not found" : "Could not load this matchup"}
        message={e instanceof ViewError ? e.message : "Something went wrong on our side. Trying again usually fixes it."}
        kind={e instanceof ViewError ? e.kind : "unknown"}
        leagueId={e instanceof ViewError && e.kind === "league" ? null : leagueId}
        entry={entry}
        retryHref={`/league/${leagueId}/gw/${gw}${qs.size ? `?${qs}` : ""}`}
      />
    );
  }

  // Once this page is sent, work out the pages most likely to be opened next, so they are ready when clicked:
  // this team's previous and next finished weeks (the arrows), then every other team in a finished week.
  if (entry !== null) {
    const finished = new Set(view.events.filter((e) => e.finished).map((e) => e.id));
    const neighbours = [gw - 1, gw + 1].filter((g) => finished.has(g));
    const others =
      view.event.finished && view.autoMode === "review"
        ? view.matches.flatMap((x) => [x.entry1.id, x.entry2.id]).filter((id): id is number => id !== null && id !== entry)
        : [];
    // The opponent first among the others: the most likely next click.
    const opp = view.matchup?.them.entryId;
    if (opp) others.sort((a, b) => Number(b === opp) - Number(a === opp));
    // Queued newest-first, so the previous week (the usual click) is queued last and so runs first.
    for (const g of [...neighbours].reverse()) warmPages(leagueId, g, [entry], true);
    const done = warmPages(leagueId, gw, others, false);
    after(() => done);
  }

  const mode: ModeParam =
    modeParam === "prep" || modeParam === "live" || modeParam === "review" ? modeParam : view.autoMode;
  const explicitMode = mode !== view.autoMode ? mode : null;

  // ?me= is the viewer's own team when they open a matchup they are not in.
  const meRaw = posInt(one(sp.me));
  const viewer = meRaw && meRaw !== entry && view.standings.some((r) => r.entryId === meRaw) ? meRaw : null;
  // Their own match, opened from the opponent's side: show it the normal way round.
  if (viewer && view.matchup?.them.entryId === viewer) redirect(viewHref(leagueId, gw, { entry: viewer, mode: explicitMode }));
  const spectating = viewer !== null && !view.meMissing && !forcePick;
  if (spectating && view.matchup) view.voice = spectatorVoice(view.matchup.me, view.matchup.them);

  const top = (
    <TopBar
      leagueId={leagueId}
      leagueName={view.leagueName}
      gw={gw}
      events={view.events}
      mode={mode}
      autoMode={view.autoMode}
      entry={entry}
      me={spectating ? viewer : null}
      deadline={view.event.deadline}
      fetchedAt={view.fetchedAt}
    />
  );

  if (view.meMissing || forcePick) {
    return (
      <>
        {top}
        <EntryPicker
          leagueId={leagueId}
          gw={gw}
          mode={modeParam === mode && mode !== view.autoMode ? mode : null}
          teams={view.standings}
          forcePick={forcePick || view.meMissing === "notInLeague"}
          message={view.meMissing === "notInLeague" ? `Team ${entry} is not in ${view.leagueName}. Pick a team from this league.` : undefined}
        />
      </>
    );
  }

  const m = view.matchup;
  const me = spectating ? viewer : entry;
  const started = view.autoMode !== "prep";
  // Each option reads the way its page does: the team on the left first. Your own match goes first in the list.
  const options = view.matches.map((mt) => {
    const { hasViewer, href } = matchupHref(leagueId, gw, mt, me, explicitMode);
    const shown = mt.entry1.id === entry || mt.entry2.id === entry;
    const left = shown ? entry : hasViewer ? me : mt.entry1.id;
    const flip = mt.entry2.id === left;
    const [a, b] = flip ? [mt.entry2, mt.entry1] : [mt.entry1, mt.entry2];
    const [s1, s2] = flip ? [mt.live2, mt.live1] : [mt.live1, mt.live2];
    const score = started ? `${s1}–${s2}` : "v";
    return { href, current: shown, mine: hasViewer, label: `${hasViewer ? "Yours: " : ""}${a.name} ${score} ${b.name}` };
  }).sort((x, y) => Number(y.mine) - Number(x.mine));
  const hasPicks = !!(m?.me.team && m?.them.team);

  return (
    <>
      {top}
      <WhatIfProvider data={mode === "live" ? view.whatIf : null} voice={view.voice}>
      {/* Desktop: shown only when viewing someone else's match. Phones: always, with a matchup picker. */}
      <div className={`spectate-wrap${spectating && m ? "" : " phone-only"}`}>
        <div className="spectate">
          {spectating && m && (
            <span className="desktop-only">Viewing <strong>{m.me.teamName}</strong> v <strong>{m.them.teamName}</strong></span>
          )}
          <span className="phone-only mx-wrap"><MatchupSelect options={options} /></span>
          {spectating && (
            <Link href={viewHref(leagueId, gw, { entry: viewer, mode: explicitMode })}>
              ← <span className="desktop-only">Back to </span>my match
            </Link>
          )}
        </div>
      </div>
      <main className="grid">
        <aside className="col-left">
          <LeagueColumn view={view} entry={entry} viewer={spectating ? viewer : entry} mode={explicitMode} />
        </aside>

        {mode === "prep" && view.prep && m ? (
          <PrepView
            prep={view.prep}
            storageKey={`fpl-h2h:plan:${leagueId}:${gw}:${entry}`}
            meName={m.me.teamName}
            meManager={m.me.managerName}
            voice={view.voice}
            themName={m.them.teamName}
            themManager={m.them.managerName}
            gw={gw}
          />
        ) : (
        <>
        <div className="col-middle">
          {view.notes.map((n) => <p key={n} className="notice">{n}</p>)}

          {mode === "prep" && view.prep && m ? null : mode === "prep" ? (
            <section className="panel">
              <h2>Prep</h2>
              <p className="muted">
                {view.autoMode === "prep"
                  ? "No matchup found to prepare for."
                  : "Prep is only available before the deadline, when picks are still hidden. Switch to Live or Review."}
              </p>
            </section>
          ) : hasPicks ? (
            <>
              <MatchupPanel view={view} finished={view.event.finished} />
            </>
          ) : (
            <section className="panel">
              <p className="muted">
                {view.autoMode === "prep"
                  ? "Picks for this gameweek are not public until the deadline passes."
                  : "No picks to show for this matchup."}
              </p>
            </section>
          )}
          {!spectating && <SwitchTeamLink view={view} />}
        </div>

        <aside className="col-right">
          {mode === "review" && !view.event.finished && (
            <section className="panel"><h2>Review</h2><p className="muted small">The review appears once every match in this gameweek is finished.</p></section>
          )}
          {mode !== "prep" && hasPicks && (
            <>
              {mode === "review" && view.event.finished && <ReviewSummary view={view} />}
              {mode === "live" && view.whatIf && <WhatIfSummary />}
            </>
          )}
        </aside>
        </>
        )}
      </main>
      </WhatIfProvider>
      <TimingReadout timing={timing} />
    </>
  );
}
