"use client";

import { useEffect, useMemo, useState } from "react";
import BenchPair from "./BenchPair";
import InfoTip from "./InfoTip";
import { InjuryIcon, TipBadge } from "./PlayerRow";
import { Pitch, PitchPair } from "./Pitch";
import TeamViewToggle from "./TeamViewToggle";
import ScoreRangeChart from "./ScoreRangeChart";
import VersusHero from "./VersusHero";
import { projectTeam, simTeamFromProj, type PlayerProj, type ProjRow, type ProjTeam } from "@/lib/fpl/project";
import { formatChance, marginStats, simulateTeams, winChance } from "@/lib/fpl/sim";
import type { PrepData } from "@/lib/matchup";
import { readStorage, writeStorage } from "@/lib/urls";
import { voice as makeVoice, type VoiceData } from "@/lib/voice";

const POS = { 1: "GKP", 2: "DEF", 3: "MID", 4: "FWD" } as const;
const money = (tenths: number) => `£${(tenths / 10).toFixed(1)}m`;
const signed = (n: number) => (n > 0 ? `+${n.toFixed(1)}` : n < 0 ? `−${Math.abs(n).toFixed(1)}` : "0.0");

function fixtureText(p: PlayerProj) {
  if (p.fixtures.length === 0) return "No game this week";
  return p.fixtures
    .map((f) => `${f.opp} (${f.home ? "H" : "A"}) · ${f.difficulty >= 4 ? "tough" : f.difficulty <= 2 ? "easy" : "medium"}`)
    .join(", ");
}
function flag(p: PlayerProj) {
  if (p.availability === 0) return p.news || "Not expected to play";
  if (p.availability < 1) return `${Math.round(p.availability * 100)}% chance of playing${p.news ? ` · ${p.news}` : ""}`;
  return null;
}
/** Doubt over playing as a short "+ 50%" (medical cross) badge; FPL's news on hover or tap. */
function Avail({ p }: { p: PlayerProj }) {
  if (p.availability >= 1) return null;
  const pct = Math.round(p.availability * 100);
  return (
    <TipBadge text={<><InjuryIcon /> {pct}%</>} kind={pct >= 75 ? "doubt" : "out"} label={`${pct}% chance of playing`}>
      {p.news || `${pct}% chance of playing`}
    </TipBadge>
  );
}

/**
 * Why FPL would refuse this transfer, or null if it is allowed: over budget (when the bank is known) or a 4th
 * player from one club. A plan FPL would refuse is never simulated.
 */
function transferBlock(prep: PrepData, players: Map<number, PlayerProj>, outId: number, inId: number): string | null {
  const out = players.get(outId), inn = players.get(inId);
  if (!out || !inn || !prep.me) return "Player not found";
  if (prep.me.bank !== null) {
    const short = inn.cost - (prep.me.bank + out.cost);
    if (short > 0) return `needs ${money(short)} more`;
  }
  const sameClub = prep.me.base.filter((b) => b.playerId !== outId && players.get(b.playerId)?.teamShort === inn.teamShort).length;
  if (sameClub >= 3) return `already 3 from ${inn.teamShort}`;
  return null;
}

interface Plan {
  captainId: number | null;
  out: number | null;
  in: number | null;
}
const EMPTY: Plan = { captainId: null, out: null, in: null };

function Row({ r, side }: { r: ProjRow; side: "me" | "them" | "bench" | "shared" }) {
  const f = flag(r.player);
  return (
    <div className={`prow ${side}`}>
      <span className="pos">{POS[r.player.position]}</span>
      <div style={{ minWidth: 0 }}>
        <div className="nm">
          <span className="nm-t">{r.player.name} <span className="muted small">{r.player.teamShort}</span></span>
          {r.isCaptain && <span className="badge" title="Captain">C ×{r.multiplier}</span>}
          {r.isVice && !r.isCaptain && <span className="badge vc" title="Vice captain">V</span>}
          {r.transferredIn && <TipBadge text="New" kind="in" label="Planned transfer">Coming in with the transfer in your plan.</TipBadge>}
          {r.role === "subIn" && <TipBadge text="On" kind="in" label="Likely sub on">Likely to come off the bench, as a starter is not expected to play.</TipBadge>}
          {r.role === "subOut" && <TipBadge text="Out" kind="out" label="Likely out">Not expected to play, so a bench player likely comes on.</TipBadge>}
          <Avail p={r.player} />
        </div>
        <div className="sub" title={`${fixtureText(r.player)} · form ${r.player.form.toFixed(1)}${f ? ` · ${f}` : ""}`}>
          {fixtureText(r.player)} · form {r.player.form.toFixed(1)}
        </div>
      </div>
      <span className="sub num">{r.multiplier > 1 ? `${r.player.proj} × ${r.multiplier}` : ""}</span>
      <span className="pts num">{side === "bench" ? r.player.proj.toFixed(1) : r.contribution.toFixed(1)}</span>
    </div>
  );
}

function groups(me: ProjTeam, them: ProjTeam) {
  const mine = me.rows.filter((r) => r.counts);
  const theirs = new Map(them.rows.filter((r) => r.counts).map((r) => [r.player.id, r]));
  const shared: { mine: ProjRow; theirs: ProjRow; net: number }[] = [];
  const onlyMine: ProjRow[] = [];
  for (const r of mine) {
    const t = theirs.get(r.player.id);
    if (t) {
      shared.push({ mine: r, theirs: t, net: r.contribution - t.contribution });
      theirs.delete(r.player.id);
    } else onlyMine.push(r);
  }
  const byPos = (a: ProjRow, b: ProjRow) => a.player.position - b.player.position || b.contribution - a.contribution;
  return { shared, onlyMine: onlyMine.sort(byPos), onlyTheirs: [...theirs.values()].sort(byPos) };
}

export default function PrepView({
  prep,
  storageKey,
  meName,
  meManager,
  voice,
  themName,
  themManager,
  gw,
}: {
  prep: PrepData;
  storageKey: string;
  meName: string;
  meManager: string;
  voice?: VoiceData;
  themName: string;
  themManager: string;
  gw: number;
}) {
  const v = makeVoice(voice);
  const players = useMemo(() => new Map(prep.players.map((p) => [p.id, p])), [prep.players]);
  const [plan, setPlan] = useState<Plan>(EMPTY);
  const [query, setQuery] = useState("");

  useEffect(() => {
    // Someone else's matchup: show their likely team as is; plans are only for your own.
    if (v.spectator) return;
    try {
      const raw = readStorage(storageKey);
      if (raw) setPlan({ ...EMPTY, ...JSON.parse(raw) });
    } catch {
      /* ignore bad saved plan */
    }
  }, [storageKey, v.spectator]);
  const save = (p: Plan) => {
    if (v.spectator) return;
    setPlan(p);
    writeStorage(storageKey, JSON.stringify(p));
  };

  // A saved transfer can become impossible (prices change), so only a legal one is ever applied.
  const legalTransfer = plan.out && plan.in && !transferBlock(prep, players, plan.out, plan.in) ? { out: plan.out, in: plan.in } : null;
  const transferKey = legalTransfer ? `${legalTransfer.out}>${legalTransfer.in}` : "";
  const sims = useMemo(() => {
    if (!prep.me || !prep.them) return null;
    const tr = legalTransfer;
    const mine = projectTeam(prep.me.base, players, prep.minPlay, { captainId: plan.captainId, transfer: tr });
    const base = projectTeam(prep.me.base, players, prep.minPlay);
    const theirs = projectTeam(prep.them.base, players, prep.minPlay);
    const [a, b, c] = simulateTeams(
      [simTeamFromProj(mine, prep.minPlay), simTeamFromProj(theirs, prep.minPlay), simTeamFromProj(base, prep.minPlay)],
      2500,
      gw,
    );
    return { me: a, them: b, margin: marginStats(a, b), win: winChance(a, b), baseWin: winChance(c, b), baseMean: c.mean };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prep, players, plan.captainId, transferKey, gw]);

  if (!prep.me || !prep.them || !sims) {
    return (
      <section className="panel">
        <h2>Prep</h2>
        <p className="muted">No previous gameweek team to base a likely XI on yet.</p>
      </section>
    );
  }

  const transfer = legalTransfer;
  const staleBlock = plan.out && plan.in ? transferBlock(prep, players, plan.out, plan.in) : null;
  const baseline = projectTeam(prep.me.base, players, prep.minPlay);
  const me = projectTeam(prep.me.base, players, prep.minPlay, { captainId: plan.captainId, transfer });
  const them = projectTeam(prep.them.base, players, prep.minPlay);
  const themBase = projectTeam(prep.them.base, players, prep.minPlay);
  const planEffect = me.total - baseline.total;
  const g = groups(me, them);
  const sharedIds = new Set(g.shared.map((s) => s.mine.player.id));

  const squadIds = new Set(me.rows.map((r) => r.player.id));
  const outPlayer = plan.out ? players.get(plan.out) : undefined;
  const inPlayer = legalTransfer ? players.get(legalTransfer.in) : undefined;
  const bankAfter =
    prep.me.bank !== null && outPlayer && inPlayer ? prep.me.bank + outPlayer.cost - inPlayer.cost : prep.me.bank;
  // Transfers FPL would refuse stay in the list, greyed out with the reason, but cannot be picked.
  const matching = outPlayer
    ? prep.players
        .filter((p) => p.position === outPlayer.position && !squadIds.has(p.id) && p.id !== plan.in)
        .concat(inPlayer ? [inPlayer] : [])
        .filter((p) => !query || p.name.toLowerCase().includes(query.toLowerCase()) || p.teamShort.toLowerCase() === query.toLowerCase())
        .sort((a, b) => b.proj - a.proj)
    : [];
  const blocks = new Map(outPlayer ? matching.map((p) => [p.id, transferBlock(prep, players, outPlayer.id, p.id)]) : []);
  const allowed = matching.filter((p) => !blocks.get(p.id));
  // The 12 best allowed players, plus up to 10 better-projected ones that are not allowed, in projection order.
  const floor = allowed.length ? allowed[Math.min(11, allowed.length - 1)].proj : -Infinity;
  const blockedShown = new Set(matching.filter((p) => blocks.get(p.id) && p.proj >= floor).slice(0, 10).map((p) => p.id));
  const shownAllowed = new Set(allowed.slice(0, 12).map((p) => p.id));
  const candidates = matching.filter((p) => shownAllowed.has(p.id) || blockedShown.has(p.id));
  const blockedTotal = matching.length - allowed.length;


  const xiOptions = me.rows.filter((r) => r.counts);

  return (
    <div className="prep-span">
      <div>
        <VersusHero
          me={{
            name: meName,
            sub: v.spectator ? <>{meManager} · likely XI from GW {prep.me.fromGw}</> : <>Likely XI from GW {prep.me.fromGw}</>,
            score: Math.round(sims.me.mean),
          }}
          them={{
            name: themName,
            sub: <>{themManager} · likely XI from GW {prep.them.fromGw}</>,
            score: Math.round(sims.them.mean),
          }}
          verdict={
            <>
              {sims.win >= 0.6 ? (v.spectator ? `${v.Subj("me")} is favourite` : "You're favourite") : sims.win <= 0.4 ? (v.spectator ? `${v.Subj("them")} is favourite` : "They're favourite") : "Close to a coin flip"} · projected
            </>
          }
          center={
            <span className="winline" title={`Share of 2,500 simulated gameweeks that ${v.does("me", "win", "wins")} (draws count half)`}>
              <span className="pct" style={{ color: sims.win >= 0.5 ? "var(--me)" : "var(--them)" }}>{formatChance(sims.win)}</span>
              <span className="lbl">chance {v.does("me", "win", "wins")}</span>
            </span>
          }
          axis={{ left: null, right: null }}
          tags={{ me: v.tag("me"), them: v.tag("them") }}
        />
        <p className="notice small" style={{ marginTop: 12 }}>
          <strong>Likely, not locked:</strong> last gameweek&apos;s teams, until picks go public at the deadline.
          <InfoTip label="How the projection works">
            Transfers and captain changes made since last gameweek are not public until the deadline. Projections come
            from each player&apos;s chance of starting, expected goals and assists, their team&apos;s chance of a clean sheet
            against this opponent, and bonus and defensive rates, using GW{" "}
            {prep.windowGws.length ? `${prep.windowGws[0]}–${prep.windowGws[prep.windowGws.length - 1]}` : "—"} (recent weeks count more).
          </InfoTip>
          {prep.them.note && <> {prep.them.note}</>}
        </p>

        <ScoreRangeChart
          runs={2500}
          me={{ label: v.tag("me"), samples: sims.me.samples, mean: sims.me.mean, p10: sims.me.p10, p90: sims.me.p90 }}
          them={{ label: v.tag("them"), samples: sims.them.samples, mean: sims.them.mean, p10: sims.them.p10, p90: sims.them.p90 }}
        />

        {!v.spectator && (
        <section className="panel" aria-label="Your plan">
          <h2>Your plan for GW {gw}</h2>
          <div className="plan-grid">
            <label>
              <span className="small muted">Captain</span>
              <select
                value={me.captainId ?? ""}
                onChange={(e) => save({ ...plan, captainId: Number(e.target.value) || null })}
              >
                {xiOptions
                  .slice()
                  .sort((a, b) => b.player.proj - a.player.proj)
                  .map((r) => (
                    <option key={r.player.id} value={r.player.id}>
                      {r.player.name} ({r.player.proj.toFixed(1)} → {(r.player.proj * 2).toFixed(1)})
                    </option>
                  ))}
              </select>
            </label>
            <label>
              <span className="small muted">Transfer out</span>
              <select
                value={plan.out ?? ""}
                onChange={(e) => save({ ...plan, out: Number(e.target.value) || null, in: null })}
              >
                <option value="">No transfer (roll it)</option>
                {prep.me.base
                  .map((b) => players.get(b.playerId))
                  .filter((p): p is PlayerProj => !!p)
                  .sort((a, b) => a.position - b.position)
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {POS[p.position]} {p.name} ({money(p.cost)}, {p.proj.toFixed(1)})
                    </option>
                  ))}
              </select>
            </label>
          </div>

          {outPlayer && (
            <div style={{ marginTop: 10 }}>
              <label className="small muted" htmlFor="in-search">
                Replace {outPlayer.name} with ({POS[outPlayer.position]}, best projected first)
              </label>
              <input
                id="in-search"
                className="search"
                placeholder="Search name or team (e.g. LIV)"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              <ul className="cand">
                {candidates.map((p) => {
                  const why = blocks.get(p.id);
                  return (
                    <li key={p.id}>
                      <button
                        type="button"
                        aria-pressed={plan.in === p.id}
                        disabled={!!why}
                        className={why ? "blocked" : undefined}
                        onClick={() => save({ ...plan, in: p.id })}
                      >
                        <span>
                          <strong>{p.name}</strong> <span className="muted small">{p.teamShort} · {fixtureText(p)}</span>
                          {why ? (
                            <span className="cand-why small"> · Can&rsquo;t pick: {why}</span>
                          ) : (
                            flag(p) && <span className="warn small"> · {flag(p)}</span>
                          )}
                        </span>
                        <span className="num">
                          {money(p.cost)} · <strong>{p.proj.toFixed(1)}</strong> ({signed(p.proj - outPlayer.proj)})
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
              {matching.length === 0 ? (
                <p className="small muted">
                  {query ? `No ${POS[outPlayer.position]} matches "${query}".` : `No other ${POS[outPlayer.position]} to pick.`}
                </p>
              ) : allowed.length === 0 ? (
                <p className="small muted">
                  {query ? `No ${POS[outPlayer.position]} matching "${query}"` : `No ${POS[outPlayer.position]}`} fits your budget
                  and the 3-per-club rule{blockedTotal > candidates.length ? `; the best ${candidates.length} are shown greyed out` : ""}.
                </p>
              ) : null}
            </div>
          )}

          {staleBlock && (
            <p className="notice small" role="status">
              Your saved transfer ({players.get(plan.out!)?.name} out, {players.get(plan.in!)?.name} in) is not possible now: {staleBlock}.
              It is left out of the numbers below. Pick another player, or reset the plan.
            </p>
          )}
          <ul className="facts" style={{ marginTop: 12 }}>
            <li>
              <span>
                Bank after
                <InfoTip label="About the bank" align="left">Uses current prices; your real selling price may be lower. Your plan is saved in this browser only.</InfoTip>
              </span>
              <span className={`num ${bankAfter !== null && bankAfter < 0 ? "warn" : ""}`}>
                {bankAfter === null ? "unknown" : bankAfter < 0 ? `${money(-bankAfter)} over budget` : `≈ ${money(bankAfter)}`}
              </span>
            </li>
            <li>
              <span>Effect on your projected score</span>
              <span className={`num ${planEffect > 0 ? "net-pos" : planEffect < 0 ? "net-neg" : ""}`}>{signed(planEffect)}</span>
            </li>
            <li>
              <span>Win chance</span>
              <span className="num">
                {formatChance(sims.baseWin)} → <strong>{formatChance(sims.win)}</strong>
              </span>
            </li>
          </ul>
          {me.notes.map((n) => <p key={n} className="small muted">{n}</p>)}
          {plan !== EMPTY && (plan.captainId || plan.out) && (
            <p className="small muted">
              <button type="button" className="linklike" onClick={() => { setQuery(""); save(EMPTY); }}>Reset plan</button>
            </p>
          )}
          <p className="deeplinks">
            <a href="https://fantasy.premierleague.com/transfers" target="_blank" rel="noreferrer">Make transfer on FPL ↗</a>
            <a href="https://fantasy.premierleague.com/my-team" target="_blank" rel="noreferrer">Set captain on FPL ↗</a>
          </p>
        </section>
        )}

        <section className="panel" aria-label="Likely teams">
          <h2>
            <span>
              Likely teams, projected
              <InfoTip label="About these numbers" align="left">
                Each number is the player&rsquo;s projected points this gameweek, captain included. Easy, medium or tough is
                FPL&rsquo;s fixture difficulty (1&ndash;2, 3, 4&ndash;5 out of 5). Form is FPL&rsquo;s average points per match over
                the last 30 days.
              </InfoTip>
            </span>
            <TeamViewToggle />
          </h2>
          <div className="groups tv-list">
            {([["me", g.onlyMine, (s: (typeof g.shared)[number]) => s.mine], ["them", g.onlyTheirs, (s: (typeof g.shared)[number]) => s.theirs]] as const).map(
              ([w, only, pick]) => (
                <div key={w}>
                  <div className="group-head">
                    <h3 style={{ color: `var(--${w})` }}>Only {v.own(w)}</h3>
                    <span className="sum num" style={{ color: `var(--${w})` }}>
                      {only.reduce((s, r) => s + r.contribution, 0).toFixed(1)}
                    </span>
                  </div>
                  {only.map((r) => <Row key={r.player.id} r={r} side={w} />)}
                  {g.shared.length > 0 && (
                    <>
                      <div className="group-head shared-head">
                        <h3>Shared ({g.shared.length})</h3>
                        <span className="small muted">Cancel out unless the captain differs</span>
                      </div>
                      {g.shared.map((s) => <Row key={s.mine.player.id} r={pick(s)} side="shared" />)}
                    </>
                  )}
                </div>
              ),
            )}
          </div>
          <PitchPair projected>
            {([["me", me], ["them", themBase]] as const).map(([w, t]) => (
              <Pitch
                key={w}
                side={w}
                label={v.tag(w)}
                players={t.rows.filter((r) => r.counts).map((r) => ({
                  id: r.player.id,
                  name: r.player.name,
                  teamShort: r.player.teamShort,
                  position: r.player.position,
                  pts: r.contribution.toFixed(1),
                  captain: r.isCaptain,
                  vice: r.isVice && !r.isCaptain,
                  shared: sharedIds.has(r.player.id),
                  avail: r.player.availability < 1 ? { pct: Math.round(r.player.availability * 100), news: r.player.news } : undefined,
                  title: `${r.player.name} · ${fixtureText(r.player)}${flag(r.player) ? ` · ${flag(r.player)}` : ""}`,
                }))}
              />
            ))}
          </PitchPair>
          <div style={{ marginTop: 12 }}>
            {(() => {
              const bench = (t: typeof me) => t.rows.filter((r) => !r.counts);
              const proj = (t: typeof me) => bench(t).reduce((n, r) => n + r.player.proj, 0).toFixed(1);
              const side = (w: "me" | "them", t: typeof me) => ({
                side: w,
                title: `${v.Poss(w)} bench`,
                total: `${proj(t)} proj`,
                rows: bench(t).map((r) => <Row key={r.player.id} r={r} side="bench" />),
              });
              return (
                <BenchPair
                  summary={<><strong>Benches</strong> <span className="muted small">{v.tag("me")} {proj(me)} v {v.tag("them")} {proj(themBase)} projected</span></>}
                  me={side("me", me)}
                  them={side("them", themBase)}
                />
              );
            })()}
          </div>
        </section>
      </div>

      <aside>
        <section className="panel" aria-label="League stakes">
          <h2>League stakes{v.spectator && <span>for {v.obj("me")}</span>}</h2>
          <ul className="facts">
            {prep.stakes.map((s) => (
              <li key={s.result}>
                <span>{s.result === "W" ? "Win" : s.result === "D" ? "Draw" : "Loss"} · {s.points} pts</span>
                <span className="num">
                  {s.bestRank === s.worstRank ? ordinal(s.bestRank) : `${ordinal(s.bestRank)} to ${ordinal(s.worstRank)}`}
                </span>
              </li>
            ))}
          </ul>
          <p className="small muted">Range depends on the other five matches.</p>
        </section>
      </aside>
    </div>
  );
}

function ordinal(n: number) {
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}
