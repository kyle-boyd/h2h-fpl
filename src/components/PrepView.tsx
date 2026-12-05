"use client";

import { useEffect, useMemo, useState } from "react";
import LocalTime, { LONG } from "./LocalTime";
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
    .map((f) => `${f.opp} (${f.home ? "H" : "A"})${f.difficulty >= 4 ? " · tough" : f.difficulty <= 2 ? " · easy" : ""}`)
    .join(", ");
}
function flag(p: PlayerProj) {
  if (p.availability === 0) return p.news || "Not expected to play";
  if (p.availability < 1) return `${Math.round(p.availability * 100)}% chance of playing${p.news ? ` · ${p.news}` : ""}`;
  return null;
}

interface Plan {
  captainId: number | null;
  out: number | null;
  in: number | null;
}
const EMPTY: Plan = { captainId: null, out: null, in: null };

function Row({ r, side }: { r: ProjRow; side: "me" | "them" | "bench" }) {
  const f = flag(r.player);
  return (
    <div className={`prow ${side}`}>
      <span className="pos">{POS[r.player.position]}</span>
      <div style={{ minWidth: 0 }}>
        <div className="nm">
          {r.player.name} <span className="muted small">{r.player.teamShort}</span>
          {r.isCaptain && <span className="badge">C ×{r.multiplier}</span>}
          {r.isVice && !r.isCaptain && <span className="badge vc">V</span>}
          {r.transferredIn && <span className="badge in">New</span>}
          {r.role === "subIn" && <span className="badge in">Likely sub on</span>}
          {r.role === "subOut" && <span className="badge out">Likely out</span>}
        </div>
        <div className="sub">
          {fixtureText(r.player)} · form {r.player.form.toFixed(1)}
          {f && <span className="warn"> · {f}</span>}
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
  deadline,
}: {
  prep: PrepData;
  storageKey: string;
  meName: string;
  meManager: string;
  voice?: VoiceData;
  themName: string;
  themManager: string;
  gw: number;
  deadline: string;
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

  const transferKey = plan.out && plan.in ? `${plan.out}>${plan.in}` : "";
  const sims = useMemo(() => {
    if (!prep.me || !prep.them) return null;
    const tr = plan.out && plan.in ? { out: plan.out, in: plan.in } : null;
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

  const transfer = plan.out && plan.in ? { out: plan.out, in: plan.in } : null;
  const baseline = projectTeam(prep.me.base, players, prep.minPlay);
  const me = projectTeam(prep.me.base, players, prep.minPlay, { captainId: plan.captainId, transfer });
  const them = projectTeam(prep.them.base, players, prep.minPlay);
  const themBase = projectTeam(prep.them.base, players, prep.minPlay);
  const planEffect = me.total - baseline.total;
  const g = groups(me, them);

  const squadIds = new Set(me.rows.map((r) => r.player.id));
  const outPlayer = plan.out ? players.get(plan.out) : undefined;
  const inPlayer = plan.in ? players.get(plan.in) : undefined;
  const bankAfter =
    prep.me.bank !== null && outPlayer && inPlayer ? prep.me.bank + outPlayer.cost - inPlayer.cost : prep.me.bank;
  const teamCount = (teamShort: string) =>
    me.rows.filter((r) => r.player.teamShort === teamShort && !(plan.out && r.player.id === plan.in)).length;

  const candidates = outPlayer
    ? prep.players
        .filter((p) => p.position === outPlayer.position && !squadIds.has(p.id))
        .filter((p) => !query || p.name.toLowerCase().includes(query.toLowerCase()) || p.teamShort.toLowerCase() === query.toLowerCase())
        .sort((a, b) => b.proj - a.proj)
        .slice(0, 12)
    : [];

  const weakSpots = them.rows
    .filter((r) => r.counts || r.role === "subOut")
    .map((r) => {
      const p = r.player;
      const reasons: string[] = [];
      if (p.fixtures.length === 0) reasons.push("no game this week");
      else if (p.availability === 0) reasons.push(p.news || "not expected to play");
      else if (p.availability < 1) reasons.push(`${Math.round(p.availability * 100)}% chance of playing`);
      if (p.fixtures.some((f) => f.difficulty >= 4)) reasons.push(`tough fixture (${p.fixtures.map((f) => f.opp).join(", ")})`);
      if (p.fixtures.length > 0 && p.availability > 0 && p.proj < 2) reasons.push("low recent output");
      return { r, reasons };
    })
    .filter((x) => x.reasons.length > 0);

  const xiOptions = me.rows.filter((r) => r.counts);
  const viceName = me.rows.find((r) => r.isVice)?.player.name;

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
          axis={{
            left: <>Likely <b>{sims.me.p10.toFixed(0)}–{sims.me.p90.toFixed(0)}</b></>,
            right: <>Likely <b>{sims.them.p10.toFixed(0)}–{sims.them.p90.toFixed(0)}</b></>,
          }}
          tags={{ me: v.tag("me"), them: v.tag("them") }}
        />
        <p className="notice small" style={{ marginTop: 12 }}>
          <strong>Likely, not locked.</strong> Both teams are last gameweek&apos;s picks; transfers and captain changes made
          since are not public until the deadline. Projections come from each player&apos;s chance of starting, expected goals
          and assists, their team&apos;s chance of a clean sheet against this opponent, and bonus and defensive rates, using GW{" "}
          {prep.windowGws.length ? `${prep.windowGws[0]}–${prep.windowGws[prep.windowGws.length - 1]}` : "—"} (recent weeks count
          more).
          {prep.them.note && <> {prep.them.note}</>}
        </p>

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
                  const over = prep.me!.bank !== null ? p.cost - (prep.me!.bank + outPlayer.cost) : 0;
                  const three = teamCount(p.teamShort) >= 3 && outPlayer.teamShort !== p.teamShort;
                  return (
                    <li key={p.id}>
                      <button
                        type="button"
                        aria-pressed={plan.in === p.id}
                        onClick={() => save({ ...plan, in: p.id })}
                      >
                        <span>
                          <strong>{p.name}</strong> <span className="muted small">{p.teamShort} · {fixtureText(p)}</span>
                          {flag(p) && <span className="warn small"> · {flag(p)}</span>}
                          {over > 0 && <span className="warn small"> · {money(over)} over budget</span>}
                          {three && <span className="warn small"> · would be 4th from {p.teamShort}</span>}
                        </span>
                        <span className="num">
                          {money(p.cost)} · <strong>{p.proj.toFixed(1)}</strong> ({signed(p.proj - outPlayer.proj)})
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          <ul className="facts" style={{ marginTop: 12 }}>
            <li>
              <span>Plan</span>
              <span style={{ textAlign: "right" }}>
                {outPlayer && inPlayer ? `${outPlayer.name} → ${inPlayer.name}` : "No transfer"}, captain{" "}
                {players.get(me.captainId ?? 0)?.name ?? "—"}, vice {viceName ?? "—"}
              </span>
            </li>
            <li>
              <span>Bank after</span>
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
          <p className="small muted">
            Bank uses current prices; your real selling price may be lower. Saved in this browser only.{" "}
            {plan !== EMPTY && (plan.captainId || plan.out) && (
              <button type="button" className="linklike" onClick={() => { setQuery(""); save(EMPTY); }}>Reset plan</button>
            )}
          </p>
          <p className="deeplinks">
            <a href="https://fantasy.premierleague.com/transfers" target="_blank" rel="noreferrer">Make transfer on FPL ↗</a>
            <a href="https://fantasy.premierleague.com/my-team" target="_blank" rel="noreferrer">Set captain on FPL ↗</a>
            <span className="small muted">Deadline <LocalTime iso={deadline} opts={LONG} fallback="…" /></span>
          </p>
        </section>
        )}

        <section className="panel" aria-label="Likely teams">
          <h2>Likely teams, projected</h2>
          <div className="groups">
            <div>
              <div className="group-head">
                <h3 style={{ color: "var(--me)" }}>Only {v.own("me")}</h3>
                <span className="sum num" style={{ color: "var(--me)" }}>
                  {g.onlyMine.reduce((s, r) => s + r.contribution, 0).toFixed(1)}
                </span>
              </div>
              {g.onlyMine.map((r) => <Row key={r.player.id} r={r} side="me" />)}
            </div>
            <div>
              <div className="group-head">
                <h3 style={{ color: "var(--them)" }}>Only {v.own("them")}</h3>
                <span className="sum num" style={{ color: "var(--them)" }}>
                  {g.onlyTheirs.reduce((s, r) => s + r.contribution, 0).toFixed(1)}
                </span>
              </div>
              {g.onlyTheirs.map((r) => <Row key={r.player.id} r={r} side="them" />)}
            </div>
          </div>
          <div className="group-head">
            <h3>Shared ({g.shared.length})</h3>
            <span className="small muted">Cancel out unless the captain differs.</span>
          </div>
          {g.shared.map(({ mine, theirs, net }) => (
            <div key={mine.player.id} className={`shared-row${Math.abs(net) > 0.05 ? " swing" : ""}`}>
              <span className="small">{POS[mine.player.position]}</span>
              <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {mine.player.name} <span className="small muted">{mine.player.teamShort}</span>
                {mine.isCaptain && <span className="badge">{v.shortTag("me")} C</span>}
                {theirs.isCaptain && <span className="badge">{v.spectator ? v.shortTag("them") : "Their"} C</span>}
              </span>
              <span className="c num">{mine.contribution.toFixed(1)}</span>
              <span className="c num">{theirs.contribution.toFixed(1)}</span>
              <span className={`c num ${net > 0 ? "net-pos" : net < 0 ? "net-neg" : ""}`}>{signed(net)}</span>
            </div>
          ))}
          <div className="groups" style={{ marginTop: 12 }}>
            <div>
              <div className="group-head"><h3>{v.Poss("me")} bench</h3></div>
              {me.rows.filter((r) => !r.counts).map((r) => <Row key={r.player.id} r={r} side="bench" />)}
            </div>
            <div>
              <div className="group-head"><h3>{v.Poss("them")} bench</h3></div>
              {themBase.rows.filter((r) => !r.counts).map((r) => <Row key={r.player.id} r={r} side="bench" />)}
            </div>
          </div>
        </section>
      </div>

      <aside>
        <section className="panel" aria-label="Differential finder">
          <h2>Differential finder</h2>
          <h3 style={{ color: "var(--me)" }}>{v.Poss("me")} edge</h3>
          <ul className="facts">
            {g.onlyMine.slice().sort((a, b) => b.contribution - a.contribution).map((r) => (
              <li key={r.player.id}>
                <span>
                  <span style={{ color: "var(--ink)", fontWeight: 600 }}>{r.player.name}</span>{" "}
                  <span className="small">{fixtureText(r.player)} · form {r.player.form.toFixed(1)}</span>
                </span>
                <span className="num net-pos">{r.contribution.toFixed(1)}</span>
              </li>
            ))}
          </ul>
          <h3 style={{ color: "var(--them)" }}>{v.Poss("them")} edge</h3>
          <ul className="facts">
            {g.onlyTheirs.slice().sort((a, b) => b.contribution - a.contribution).map((r) => (
              <li key={r.player.id}>
                <span>
                  <span style={{ color: "var(--ink)", fontWeight: 600 }}>{r.player.name}</span>{" "}
                  <span className="small">{fixtureText(r.player)} · form {r.player.form.toFixed(1)}</span>
                </span>
                <span className="num net-neg">{r.contribution.toFixed(1)}</span>
              </li>
            ))}
          </ul>
        </section>

        <section className="panel" aria-label="Weak spots">
          <h2>{v.Poss("them")} weak spots</h2>
          {weakSpots.length === 0 ? (
            <p className="muted small">Nothing obvious: no injuries, blanks or tough fixtures in {v.poss("them")} likely XI.</p>
          ) : (
            <ul className="facts">
              {weakSpots.map(({ r, reasons }) => (
                <li key={r.player.id}>
                  <span><span style={{ color: "var(--ink)", fontWeight: 600 }}>{r.player.name}</span></span>
                  <span className="small" style={{ textAlign: "right" }}>{reasons.join(" · ")}</span>
                </li>
              ))}
            </ul>
          )}
        </section>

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
