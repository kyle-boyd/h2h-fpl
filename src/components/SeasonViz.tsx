"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { SeasonSeries } from "@/lib/season";
import { viewHref } from "@/lib/urls";
import InfoTip from "./InfoTip";
import LinkRow from "./LinkRow";
import { announceNavigation } from "./NavPending";

export const ordinal = (n: number) =>
  `${n}${n % 10 === 1 && n % 100 !== 11 ? "st" : n % 10 === 2 && n % 100 !== 12 ? "nd" : n % 10 === 3 && n % 100 !== 13 ? "rd" : "th"}`;
const RESULT_WORD = { W: "Won", D: "Drew", L: "Lost" } as const;
const short = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

const useIso = typeof window === "undefined" ? useEffect : useLayoutEffect;

/** Width of a chart's box, measured on the client; null until then so nothing draws at a guessed size. */
function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState<number | null>(null);
  useIso(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => { const v = Math.round(el.clientWidth); setW(v > 40 ? v : null); };
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    measure();
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

/** A tooltip that follows the pointer inside a chart box. */
function useTip() {
  const [tip, setTip] = useState<{ x: number; y: number; body: ReactNode } | null>(null);
  const show = (e: React.PointerEvent, box: HTMLElement | null, body: ReactNode) => {
    if (!box) return;
    const r = box.getBoundingClientRect();
    setTip({ x: e.clientX - r.left, y: e.clientY - r.top, body });
  };
  const el = tip && (
    <div className="viz-tip" style={{ left: tip.x, top: tip.y }} role="presentation">
      {tip.body}
    </div>
  );
  return { show, hide: () => setTip(null), el };
}

/* ---------------------------------------------------------------- tables */

export function SeasonTables({
  teams, gws, leagueId, latestGw, me,
}: { teams: SeasonSeries[]; gws: number[]; leagueId: number; latestGw: number; me: number | null }) {
  const [tab, setTab] = useState<"h2h" | "total">("h2h");
  const n = gws.length;
  const byTotal = [...teams].sort((a, b) => b.pointsFor - a.pointsFor);
  const href = (id: number) => viewHref(leagueId, latestGw, id === me ? { entry: me } : { entry: id, me });
  return (
    <section className="panel" aria-label="League table">
      <h2>
        <span>
          {tab === "h2h" ? "League table" : "Total points"}
          <InfoTip label="About this table" align="left">
            {tab === "h2h"
              ? <>The head to head table{n ? ` after GW ${gws[n - 1]}` : ""}. Under each team: places moved that week, won-drawn-lost, and points scored (the tiebreak). Form = last 5 results, oldest first.</>
              : <>Every team ranked by points scored all season, like a classic league. Under each team: where they sit in the head to head table. Avg = points per gameweek.</>}{" "}
            Tap a team to open its matchup.
          </InfoTip>
        </span>
        <span className="seg mini tabs" role="group" aria-label="Table shown">
          <button type="button" aria-pressed={tab === "h2h"} onClick={() => setTab("h2h")}>H2H</button>
          <button type="button" aria-pressed={tab === "total"} onClick={() => setTab("total")}>Total pts</button>
        </span>
      </h2>
      {tab === "h2h" ? (
        <table className="tbl">
          <colgroup><col className="c-rank" /><col /><col className="c-form" /><col className="c-pts" /></colgroup>
          <thead><tr><th>#</th><th className="name">Team</th><th className="name">Form</th><th title="League points">Pts</th></tr></thead>
          <tbody>
            {teams.map((t) => {
              const now = t.pos[n - 1], before = t.pos[n - 2];
              const move = n > 1 && now && before ? before - now : 0;
              const form = t.res.map((r, i) => ({ r, gw: gws[i], i })).filter((x) => x.r).slice(-5);
              return (
                <LinkRow key={t.id} href={href(t.id)} className={t.id === me ? "me" : undefined}>
                  <td className="num">{t.rank}</td>
                  <td className="name" title={`${t.name} · ${t.player}`}>
                    <Link className="row-link tm-name" href={href(t.id)}>{t.name}</Link>
                    <span className="tm-sub">
                      {move !== 0 && <span className={move > 0 ? "up" : "down"} aria-label={move > 0 ? `up ${move}` : `down ${-move}`}>{move > 0 ? "▲" : "▼"}{Math.abs(move)}</span>}
                      <span aria-label={`${t.won} won, ${t.drawn} drawn, ${t.lost} lost`}>{t.won}-{t.drawn}-{t.lost}</span>
                      <span>{t.pointsFor} pts</span>
                    </span>
                    {t.id === me && <span className="sr-only"> (you)</span>}
                  </td>
                  <td className="form">
                    <span className="form-pills" aria-label={form.map((x) => RESULT_WORD[x.r!]).join(", ") || "No results yet"}>
                      {form.map((x) => (
                        <span key={x.gw} className={`form-pill ${x.r}`} aria-hidden="true" title={`GW ${x.gw}: ${RESULT_WORD[x.r!]} ${t.scores[x.i]} v ${t.opp[x.i]}`}>{x.r}</span>
                      ))}
                    </span>
                  </td>
                  <td className="num pts">{t.points}</td>
                </LinkRow>
              );
            })}
          </tbody>
        </table>
      ) : (
        <table className="tbl">
          <colgroup><col className="c-rank" /><col /><col className="c-avg" /><col className="c-total" /></colgroup>
          <thead><tr><th>#</th><th className="name">Team</th><th title="Points per gameweek">Avg</th><th title="Points scored all season">Total</th></tr></thead>
          <tbody>
            {byTotal.map((t, i) => {
              const gap = t.rank - (i + 1);
              const played = t.scores.filter((s) => s !== null).length;
              return (
                <LinkRow key={t.id} href={href(t.id)} className={t.id === me ? "me" : undefined}>
                  <td className="num">{i + 1}</td>
                  <td className="name" title={`${t.name} · ${t.player}`}>
                    <Link className="row-link tm-name" href={href(t.id)}>{t.name}</Link>
                    <span className="tm-sub">
                      <span>{ordinal(t.rank)} in table</span>
                      {Math.abs(gap) >= 2 && <span className={gap > 0 ? "down" : "up"}>{gap > 0 ? "unlucky" : "lucky"}</span>}
                    </span>
                    {t.id === me && <span className="sr-only"> (you)</span>}
                  </td>
                  <td className="num">{played ? Math.round(t.pointsFor / played) : "–"}</td>
                  <td className="num pts">{t.pointsFor}</td>
                </LinkRow>
              );
            })}
          </tbody>
        </table>
      )}
    </section>
  );
}

/* ---------------------------------------------------------------- position race */

export function PositionRace({ teams, gws, me }: { teams: SeasonSeries[]; gws: number[]; me: SeasonSeries }) {
  const N = teams.length, G = gws.length;
  const myRank = teams.indexOf(me);
  const defaultRival = teams[myRank === 0 ? 1 : myRank - 1] ?? null;
  const [rivalId, setRivalId] = useState<number | null>(defaultRival?.id ?? null);
  const rival = teams.find((t) => t.id === rivalId && t.id !== me.id) ?? null;
  const [box, w] = useWidth();
  const { show, hide, el } = useTip();
  const [hover, setHover] = useState<number | null>(null);

  const cur = me.pos[G - 1];
  let since = G - 1;
  while (since > 0 && me.pos[since - 1] === cur) since--;
  // Skip GW 1 for the low and high: after one game the order is mostly noise.
  const settled = me.pos.slice(G > 2 ? 1 : 0).filter(Boolean);
  const worst = Math.max(...settled);
  const worstGw = gws[me.pos.lastIndexOf(worst)];
  const best = Math.min(...settled);

  const H = 240, L = 22, T = 10, B = 22;
  const R = w !== null && w < 480 ? 86 : 128;
  const x = (i: number) => (w === null || G < 2 ? L : L + (w - L - R) * (i / (G - 1)));
  const y = (p: number) => T + (H - T - B) * ((p - 1) / Math.max(1, N - 1));
  const path = (t: SeasonSeries) => {
    let d = "", pen = false;
    t.pos.forEach((p, i) => {
      if (!p) { pen = false; return; }
      d += `${pen ? "L" : "M"}${x(i).toFixed(1)},${y(p).toFixed(1)}`;
      pen = true;
    });
    return d;
  };
  const step = G > 24 ? 5 : G > 12 ? 2 : 1;
  const nameMax = R < 100 ? 10 : 16;
  const pick = (e: React.PointerEvent<SVGRectElement>) => {
    if (w === null || G < 2) return;
    const r = e.currentTarget.getBoundingClientRect();
    const i = Math.max(0, Math.min(G - 1, Math.round(((e.clientX - r.left) / r.width) * (G - 1))));
    setHover(i);
    show(e, box.current, (
      <>
        <b>GW {gws[i]}</b>
        {[me, rival].filter(Boolean).map((t) => t!.pos[i] ? (
          <div key={t!.id}>{t!.id === me.id ? "You" : t!.name}: {ordinal(t!.pos[i])} ({t!.res[i]} {t!.scores[i]})</div>
        ) : null)}
      </>
    ));
  };

  return (
    <section className="panel" aria-label="Position race">
      <h2>
        <span>Position race<InfoTip label="About this chart" align="left">League position after every gameweek, by league points and then points scored. You in blue; pick a team to compare in orange. Hover or tap for that week.</InfoTip></span>
        <span className="h2-sub">After each GW</span>
      </h2>
      <p className="viz-find">
        {cur === 1 ? "Top" : ordinal(cur)}{since > 0 ? ` since GW ${gws[since]}` : " all season"}.
        {worst !== cur && <> Lowest: <em>{ordinal(worst)}</em> in GW {worstGw}.</>}
        {best !== cur && best < worst && <> Best: {ordinal(best)}.</>}
      </p>
      <div className="viz" ref={box}>
        {w !== null && G > 0 && (
          <svg width={w} height={H} role="img" aria-label={`Your league position each gameweek: ${me.pos.map((p, i) => `GW ${gws[i]} ${p ? ordinal(p) : "none"}`).join(", ")}`}>
            {[1, Math.ceil(N / 2), N].map((p) => (
              <text key={p} x={L - 8} y={y(p) + 4} textAnchor="end">{p}</text>
            ))}
            {gws.map((g, i) => (i % step === 0 || i === G - 1) && (G - 1 - i >= step / 2 || i === G - 1) ? (
              <text key={g} x={x(i)} y={H - 4} textAnchor="middle">{g}</text>
            ) : null)}
            {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={T - 6} y2={H - B + 4} stroke="var(--line-strong)" />}
            {teams.filter((t) => t.id !== me.id && t.id !== rival?.id).map((t) => (
              <path key={t.id} d={path(t)} fill="none" stroke="var(--line-strong)" strokeWidth={1.5} strokeLinejoin="round" />
            ))}
            {[rival, me].filter(Boolean).map((t) => {
              const c = t!.id === me.id ? "var(--me)" : "var(--them)";
              const last = t!.pos[G - 1];
              return (
                <g key={t!.id}>
                  <path d={path(t!)} fill="none" stroke="var(--panel)" strokeWidth={6} strokeLinejoin="round" />
                  <path d={path(t!)} fill="none" stroke={c} strokeWidth={2.5} strokeLinejoin="round" />
                  {t!.pos.map((p, i) => p ? <circle key={i} cx={x(i)} cy={y(p)} r={i === G - 1 ? 4.5 : G > 20 ? 0 : 2.5} fill={c} stroke="var(--panel)" strokeWidth={1.5} /> : null)}
                  {last > 0 && <text className="lab" x={x(G - 1) + 9} y={y(last) + 4 + (rival && t!.id !== me.id && Math.abs(rival.pos[G - 1] - cur) <= 1 ? (rival.pos[G - 1] > cur ? 6 : -6) : 0)}>{short(t!.id === me.id ? "You" : t!.name, nameMax)}</text>}
                </g>
              );
            })}
            <rect x={L} y={0} width={Math.max(0, w - L - R)} height={H - B} fill="transparent" onPointerMove={pick} onPointerDown={pick} onPointerLeave={() => { hide(); setHover(null); }} />
          </svg>
        )}
        {el}
      </div>
      <div className="viz-foot">
        <span className="viz-key"><i style={{ background: "var(--me)" }} />You</span>
        <label className="viz-key">
          <i style={{ background: "var(--them)" }} />
          <span className="sr-only">Compare with</span>
          <select value={rival?.id ?? ""} onChange={(e) => setRivalId(e.target.value ? Number(e.target.value) : null)}>
            <option value="">No comparison</option>
            {teams.filter((t) => t.id !== me.id).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </label>
        <span className="viz-key"><i style={{ background: "var(--line-strong)" }} />Everyone else</span>
      </div>
    </section>
  );
}

/* ---------------------------------------------------------------- your weeks */

export function YourWeeks({ me, gws, avg, leagueId }: { me: SeasonSeries; gws: number[]; avg: number[]; leagueId: number }) {
  const router = useRouter();
  const [box, w] = useWidth();
  const { show, hide, el } = useTip();
  const G = gws.length;
  const above = me.scores.filter((s, i) => s !== null && s > avg[i]).length;
  const played = me.scores.filter((s) => s !== null).length;
  const H = 190, L = 26, T = 8, B = 34;
  const top = Math.max(20, Math.ceil(Math.max(...me.scores.map((s) => s ?? 0), ...avg) / 20) * 20);
  const bw = w === null ? 0 : (w - L) / Math.max(1, G);
  const y = (v: number) => T + (H - T - B) * (1 - v / top);
  const letters = bw >= 16;
  const step = bw >= 22 ? 1 : bw >= 11 ? 2 : 5;
  return (
    <section className="panel" aria-label="Your weeks">
      <h2>
        <span>Your weeks<InfoTip label="About this chart" align="left">Your score each gameweek; the dark tick is the league average that week. Blue = won. Tap a bar to open that week.</InfoTip></span>
        <span className="h2-sub">v league average</span>
      </h2>
      <p className="viz-find">Above the league average in <em>{above} of {played}</em> weeks.</p>
      <div className="viz" ref={box}>
        {w !== null && G > 0 && (
          <svg width={w} height={H} role="group" aria-label="Your score each gameweek">
            {[0, top / 2, top].map((v) => (
              <g key={v}>
                <line x1={L} x2={w} y1={y(v)} y2={y(v)} stroke="var(--line)" />
                <text x={L - 6} y={y(v) + 4} textAnchor="end">{v}</text>
              </g>
            ))}
            {gws.map((g, i) => {
              const s = me.scores[i], r = me.res[i];
              const bx = L + i * bw + bw * 0.16, bwid = Math.max(2, bw * 0.68);
              const href = viewHref(leagueId, g, { entry: me.id });
              const label = s === null ? `GW ${g}: no match` : `GW ${g}: ${RESULT_WORD[r!]} ${s} v ${me.opp[i]}. League average ${avg[i]}.`;
              const rad = Math.min(4, bwid / 2);
              return (
                <a
                  key={g}
                  href={href}
                  aria-label={label}
                  onClick={(e) => { if (e.metaKey || e.ctrlKey || e.shiftKey) return; e.preventDefault(); announceNavigation(); router.push(href); }}
                  onPointerMove={(e) => show(e, box.current, s === null ? <b>GW {g}</b> : <><b>GW {g}</b> · {RESULT_WORD[r!]} {s} v {me.opp[i]}<div>League average {avg[i]}</div></>)}
                  onPointerLeave={hide}
                  className="viz-bar"
                >
                  <rect x={L + i * bw} y={0} width={bw} height={H} fill="transparent" />
                  {s !== null && s > 0 && (
                    <path
                      d={`M${bx},${y(0)}V${y(s) + rad}q0,${-rad} ${rad},${-rad}h${bwid - 2 * rad}q${rad},0 ${rad},${rad}V${y(0)}z`}
                      fill={r === "W" ? "var(--me)" : "var(--line-strong)"}
                    />
                  )}
                  <line x1={bx - 2} x2={bx + bwid + 2} y1={y(avg[i])} y2={y(avg[i])} stroke="var(--ink)" strokeWidth={2} />
                  {(i % step === 0 || i === G - 1) && <text x={bx + bwid / 2} y={H - (letters ? 19 : 6)} textAnchor="middle">{g}</text>}
                  {letters && r && <text x={bx + bwid / 2} y={H - 4} textAnchor="middle" className={`lab res-${r}`}>{r}</text>}
                </a>
              );
            })}
          </svg>
        )}
        {el}
      </div>
      <div className="viz-foot">
        <span className="viz-key"><i className="sq" style={{ background: "var(--me)" }} />Won</span>
        <span className="viz-key"><i className="sq" style={{ background: "var(--line-strong)" }} />Drew or lost</span>
        <span className="viz-key"><i style={{ background: "var(--ink)" }} />League average</span>
      </div>
    </section>
  );
}

/* ---------------------------------------------------------------- luck */

export function LuckChart({ teams, me }: { teams: SeasonSeries[]; me: number | null }) {
  const [box, w] = useWidth();
  const { show, hide, el } = useTip();
  const rows = [...teams].sort((a, b) => b.luck - a.luck);
  const byTotal = [...teams].sort((a, b) => b.pointsFor - a.pointsFor);
  const actual = (t: SeasonSeries) => t.won + t.drawn / 2;
  const vals = teams.flatMap((t) => [t.expectedWins, actual(t)]);
  const mn = Math.floor(Math.min(...vals)), mx = Math.max(mn + 2, Math.ceil(Math.max(...vals)));
  const rowH = 26, T = 4, B = 20, H = T + rows.length * rowH + B;
  const Lw = w === null ? 0 : Math.min(150, w * 0.42);
  const x = (v: number) => (w === null ? 0 : Lw + (w - Lw - 10) * ((v - mn) / (mx - mn)));
  const ticks: number[] = [];
  const tstep = mx - mn > 8 ? 4 : 2;
  for (let v = Math.ceil(mn / tstep) * tstep; v <= mx; v += tstep) ticks.push(v);

  const unlucky = rows.at(-1);
  const unluckyTotal = unlucky ? byTotal.indexOf(unlucky) + 1 : 0;
  return (
    <section className="panel" aria-label="Luck">
      <h2>
        <span>Luck<InfoTip label="About this chart" align="left">Grey dot: wins you&rsquo;d expect if each week&rsquo;s score had played every team. Dark dot: actual wins (draws count half). Green line = more wins than the scores deserve, red = fewer.</InfoTip></span>
        <span className="h2-sub">Wins v expected</span>
      </h2>
      {unlucky && unlucky.luck <= -0.5 && (
        <p className="viz-find">
          <em>{unlucky.name}</em>{" "}
          {unluckyTotal < unlucky.rank
            ? <>are {ordinal(unluckyTotal)} on points but {ordinal(unlucky.rank)} in the table.</>
            : <>have {Math.abs(unlucky.luck).toFixed(1)} fewer wins than their scores deserve.</>}
        </p>
      )}
      <div className="viz" ref={box}>
        {w !== null && (
          <svg width={w} height={H} role="img" aria-label={rows.map((t) => `${t.name}: ${actual(t)} wins, ${t.expectedWins} expected`).join(". ")}>
            {ticks.map((v) => (
              <g key={v}>
                <line x1={x(v)} x2={x(v)} y1={T} y2={H - B} stroke="var(--line)" />
                <text x={x(v)} y={H - 4} textAnchor="middle">{v}</text>
              </g>
            ))}
            {rows.map((t, i) => {
              const cy = T + i * rowH + rowH / 2, a = actual(t), mine = t.id === me;
              return (
                <g key={t.id} onPointerMove={(e) => show(e, box.current, <><b>{t.name}</b><div>{a} wins, {t.expectedWins} expected</div><div>{t.luck > 0 ? "+" : ""}{t.luck.toFixed(1)} {t.luck >= 0 ? "lucky" : "unlucky"}</div></>)} onPointerLeave={hide}>
                  <rect x={0} y={cy - rowH / 2} width={w} height={rowH} fill="transparent" />
                  <text x={0} y={cy + 4} className={mine ? "lab me" : undefined}>{short(t.name, Lw < 130 ? 14 : 19)}</text>
                  <line x1={x(t.expectedWins)} x2={x(a)} y1={cy} y2={cy} stroke={a >= t.expectedWins ? "var(--good)" : "var(--bad)"} strokeWidth={3} strokeLinecap="round" opacity={0.55} />
                  <circle cx={x(t.expectedWins)} cy={cy} r={4.5} fill="var(--faint)" stroke="var(--panel)" strokeWidth={2} />
                  <circle cx={x(a)} cy={cy} r={4.5} fill={mine ? "var(--me)" : "var(--ink)"} stroke="var(--panel)" strokeWidth={2} />
                </g>
              );
            })}
          </svg>
        )}
        {el}
      </div>
      <div className="viz-foot">
        <span className="viz-key"><i className="dot" style={{ background: "var(--faint)" }} />Expected</span>
        <span className="viz-key"><i className="dot" style={{ background: "var(--ink)" }} />Actual</span>
      </div>
    </section>
  );
}
