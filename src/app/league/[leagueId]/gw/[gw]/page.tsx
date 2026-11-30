import type { Metadata } from "next";
import { notFound } from "next/navigation";
import EntryPicker from "@/components/EntryPicker";
import MatchupPanel from "@/components/MatchupPanel";
import { LeagueColumn, ScoreFacts, SwitchTeamLink } from "@/components/SideColumns";
import TopBar from "@/components/TopBar";
import { loadMatchup, ViewError, type MatchupView } from "@/lib/matchup";
import type { ModeParam } from "@/lib/urls";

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

  const top = (
    <TopBar
      leagueId={leagueId}
      leagueName={view.leagueName}
      gw={gw}
      events={view.events}
      mode={mode}
      autoMode={view.autoMode}
      entry={entry}
      deadline={view.event.deadline}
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
      <main className="grid">
        <aside className="col-left">
          <LeagueColumn view={view} entry={entry} />
        </aside>

        <div className="col-middle">
          {view.notes.map((n) => <p key={n} className="notice">{n}</p>)}

          {mode === "prep" ? (
            <section className="panel">
              <h2>Prep</h2>
              {m && (
                <p>
                  GW {gw}: <strong style={{ color: "var(--me)" }}>{m.me.teamName}</strong> (you) vs{" "}
                  <strong style={{ color: "var(--them)" }}>{m.them.teamName}</strong> (opponent, {m.them.managerName}).
                </p>
              )}
              <p className="muted">
                The prep view (likely XIs, projected gap, differential finder) is step 3 and is not built yet.
                Picks for this gameweek become public after the deadline.
              </p>
            </section>
          ) : hasPicks ? (
            <>
              {mode === "live" && view.autoMode === "live" && (
                <p className="notice small">
                  Points as of {new Date(view.fetchedAt).toUTCString()}. Reload to update; auto-refresh arrives in step 2.
                </p>
              )}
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
          <SwitchTeamLink view={view} />
        </div>

        <aside className="col-right">
          {mode !== "prep" && hasPicks ? (
            <ScoreFacts view={view} />
          ) : (
            <section className="panel"><h2>Differential finder</h2><p className="muted small">Arrives in step 3.</p></section>
          )}
        </aside>
      </main>
    </>
  );
}
