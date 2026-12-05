import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import BiggestSwings from "@/components/BiggestSwings";
import EntryPicker from "@/components/EntryPicker";
import MatchupPanel from "@/components/MatchupPanel";
import { LeagueColumn, ScoreFacts, SwitchTeamLink } from "@/components/SideColumns";
import PrepView from "@/components/PrepView";
import ReviewSummary from "@/components/ReviewSummary";
import TopBar from "@/components/TopBar";
import { WhatIfProvider, WhatIfSummary } from "@/components/WhatIf";
import { loadMatchup, ViewError, type MatchupView } from "@/lib/matchup";
import { viewHref, type ModeParam } from "@/lib/urls";
import { spectatorVoice } from "@/lib/voice";

export const dynamic = "force-dynamic";

type Params = Promise<{ leagueId: string; gw: string }>;
type Search = Promise<Record<string, string | string[] | undefined>>;

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const posInt = (v: string | undefined) => (v && /^\d+$/.test(v) ? Number(v) : null);

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { gw } = await params;
  return { title: `GW ${gw} · H2H Matchup` };
}

export default async function Page({ params, searchParams }: { params: Params; searchParams: Search }) {
  const { leagueId: lRaw, gw: gwRaw } = await params;
  const sp = await searchParams;
  const leagueId = posInt(lRaw);
  const gw = posInt(gwRaw);
  if (!leagueId || !gw) notFound();
  const entry = posInt(one(sp.entry));
  const modeParam = one(sp.mode);
  const forcePick = one(sp.pick) === "1";

  let view: MatchupView;
  try {
    view = await loadMatchup(leagueId, gw, entry);
  } catch (e) {
    const msg = e instanceof ViewError ? e.message : "Something went wrong loading this page.";
    if (!(e instanceof ViewError)) console.error(e);
    return <div className="error" role="alert"><strong>Could not load this matchup.</strong><p>{msg}</p></div>;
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
  const hasPicks = !!(m?.me.team && m?.them.team);

  return (
    <>
      {top}
      <WhatIfProvider data={mode === "live" ? view.whatIf : null} voice={view.voice}>
      {spectating && m && (
        <div className="spectate-wrap">
          <p className="spectate">
            <span>Viewing <strong>{m.me.teamName}</strong> v <strong>{m.them.teamName}</strong></span>
            <Link href={viewHref(leagueId, gw, { entry: viewer, mode: explicitMode })}>← Back to my match</Link>
          </p>
        </div>
      )}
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
            deadline={view.event.deadline}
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
          {mode !== "prep" && hasPicks ? (
            <>
              {mode === "review" && view.event.finished && <ReviewSummary view={view} />}
              {mode === "live" && view.whatIf && <WhatIfSummary />}
              <BiggestSwings view={view} live={view.autoMode === "live"} />
              <ScoreFacts view={view} />
            </>
          ) : (
            <section className="panel"><h2>Differential finder</h2><p className="muted small">Available in prep mode, before the deadline.</p></section>
          )}
        </aside>
        </>
        )}
      </main>
      </WhatIfProvider>
    </>
  );
}
