"use client";

import { useEffect, useRef, useState } from "react";
import type { MatchupView } from "@/lib/matchup";
import { formatChance } from "@/lib/fpl/sim";
import { voice as makeVoice, type VoiceData } from "@/lib/voice";
import InfoTip from "./InfoTip";

type Tl = NonNullable<MatchupView["timeline"]>;
type Point = Tl["points"][number];
interface Step {
  key: string;
  kickoff: string | null;
  win: number;
  matches: string[];
  movers: Point["movers"];
  games?: Point["games"];
  events?: Point["events"];
  inProgress?: boolean;
  now?: boolean;
}
/** A point on the line: a whole slot, or one match within a slot of several. */
interface Node {
  key: string;
  step: number;
  x: number;
  win: number;
  movers: Point["movers"];
  game?: { match: string; share: number; of: number };
  /** A recorded moment: when, and the match clock and score then. */
  moment?: { t: number; match: string; minute: number; score: string };
}

const DAY: Intl.DateTimeFormatOptions = { weekday: "short" };
const TIME: Intl.DateTimeFormatOptions = { hour: "numeric", minute: "2-digit" };
const H = 226, TOP = 22, BOTTOM = 46, LEFT = 40, RIGHT = 14;

/** Your win chance through the gameweek, one step per kickoff slot, shaded by who it favours. */
export default function WinTimeline({ timeline, finished, voice }: { timeline: Tl; finished: boolean; voice?: VoiceData }) {
  const v = makeVoice(voice);
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(0);
  const [hover, setHover] = useState<number | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.round(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const steps: Step[] = timeline.points.map((p, i) => ({ key: `p${i}`, ...p }));
  const playing = timeline.playing ?? { matches: [], movers: [] };
  if (timeline.now !== null) steps.push({ key: "now", kickoff: null, win: timeline.now, matches: playing.matches.map((m) => m.match), movers: playing.movers, now: true });
  const n = steps.length;
  const innerW = Math.max(0, w - LEFT - RIGHT);
  const left = timeline.slotsLeft > 0 && !finished ? 1 : 0; // room for "still to play" after now
  const xs = (i: number) => LEFT + (n + left > 1 ? (i / (n - 1 + left)) * innerW : 0);
  const y = (v: number) => TOP + (1 - v) * (H - TOP - BOTTOM);
  const mid = y(0.5);

  // Slots with several matches split into one sub-step per match, sized by its fair share of the slot's swing.
  // The matches were played at the same time, so they are drawn bunched together inside a shaded band.
  const gap = n + left > 1 ? innerW / (n - 1 + left) : innerW;
  const nodes: Node[] = [];
  const bands: { x0: number; x1: number; k: number; step: number }[] = [];
  steps.forEach((s, i) => {
    const ev = s.events;
    if (i > 0 && ev?.length) {
      // Recorded week: real moments, placed by time since kickoff across most of the gap before the slot point.
      const x0 = xs(i) - gap * 0.85;
      ev.forEach((e, j) =>
        nodes.push({ key: `${s.key}e${j}`, step: i, x: x0 + e.frac * (xs(i) - x0 - 8), win: e.win, movers: e.movers, moment: { t: e.t, match: e.match, minute: e.minute, score: e.score } }),
      );
      // A finished slot ends on its own point (final whistle and confirmed bonus); one in progress runs on to "Now".
      if (!s.inProgress) nodes.push({ key: s.key, step: i, x: xs(i), win: s.win, movers: [] });
      bands.push({ x0: x0 - 4, x1: xs(i) + 6, k: 0, step: i });
      return;
    }
    const g = s.games;
    if (i === 0 || !g || g.length < 2) {
      nodes.push({ key: s.key, step: i, x: xs(i), win: s.win, movers: s.movers });
      return;
    }
    const k = g.length;
    const spread = Math.min(gap * 0.55, 22 * (k - 1));
    let acc = steps[i - 1].win;
    g.forEach((gm, j) => {
      acc = j === k - 1 ? s.win : acc + gm.share;
      nodes.push({ key: `${s.key}g${j}`, step: i, x: xs(i) - (spread * (k - 1 - j)) / (k - 1), win: acc, movers: gm.movers, game: { match: gm.match, share: gm.share, of: k } });
    });
    bands.push({ x0: xs(i) - spread - 6, x1: xs(i) + 6, k, step: i });
  });
  const nn = nodes.length;

  // Step-after path: hold each value until the next point, then jump.
  let line = `M ${nodes[0].x} ${y(nodes[0].win)}`;
  for (let i = 1; i < nn; i++) line += ` H ${nodes[i].x} V ${y(nodes[i].win)}`;
  const end = finished ? xs(n - 1) : xs(n - 1) + (left ? gap / 3 : 0);
  line += ` H ${end}`;
  const area = `${line} V ${mid} H ${xs(0)} Z`;

  // Label the biggest swings (at most three, and only if they moved it by 10 points or more).
  // A jump is only labelled with a player who pushed it that way (a rise can come from the other side blanking).
  const moverFor = (i: number, d: number) => nodes[i].movers.find((m) => (m.side === "me") === d > 0);
  const jumps = nodes
    // "Now" is labelled with the matches being played, unless recorded moments already show them step by step.
    .map((nd, i) => ({ i, d: i > 0 && !(steps[nd.step].now && nodes[i - 1].moment) ? nd.win - nodes[i - 1].win : 0 }))
    .filter((j) => Math.abs(j.d) >= 0.1 && moverFor(j.i, j.d))
    .sort((a, b) => Math.abs(b.d) - Math.abs(a.d))
    .slice(0, w < 520 ? 2 : 3)
    .map((j) => j.i);

  const fmtDay = (iso: string) => new Date(iso).toLocaleDateString(undefined, DAY);
  const fmtTime = (iso: string) => new Date(iso).toLocaleTimeString(undefined, TIME).replace(":00", "");
  const narrow = w < 560;
  /** Two lines: the day (only where it changes) and, when there is room, the time. */
  const xLabel = (i: number): [string, string?] => {
    const s = steps[i];
    if (s.now) return ["Now"];
    if (!s.kickoff) return [narrow ? "Start" : "Deadline"];
    const prev = steps[i - 1]?.kickoff;
    const day = prev && fmtDay(prev) === fmtDay(s.kickoff) ? (narrow ? "·" : "") : fmtDay(s.kickoff);
    return narrow ? [day] : [day, fmtTime(s.kickoff)];
  };
  const sel = hover ?? nn - 1;
  const hn = nodes[sel];
  const h = steps[hn.step];
  const lastNode = sel === nn - 1;
  const lastNodeOfStep = (i: number) => i === nn - 1 || nodes[i + 1].step !== nodes[i].step;
  const clipId = "wt-clip";
  /** When a point happened: the match minute for a recorded moment, else the kickoff slot, "Now" or the deadline. */
  const whenOf = (i: number) => {
    const nd = nodes[i], s = steps[nd.step];
    if (nd.moment) return `${nd.moment.minute}'`;
    if (s.now) return "Now";
    if (!s.kickoff) return "Deadline";
    return `${nd.game ? "" : "After "}${fmtDay(s.kickoff)} ${fmtTime(s.kickoff)}`;
  };
  // The biggest swings that have a reason to show, in the order they happened.
  const moments = nodes
    .map((nd, i) => ({ i, d: i > 0 ? Math.abs(nd.win - nodes[i - 1].win) : 0 }))
    .filter((x) => x.d >= 0.03 && nodes[x.i].movers.length > 0)
    .sort((a, b) => b.d - a.d)
    .slice(0, 5)
    .map((x) => x.i)
    .sort((a, b) => a - b);

  return (
    <section className="panel" aria-label="Win chance through the gameweek">
      <h2>
        <span>
          Win chance through the week
          <InfoTip label="How this chart works" align="left">
            {timeline.points.some((p) => p.events?.length)
              ? "Recorded live: inside each shaded band, every point is a moment either team's points changed, as FPL showed it (checked every few minutes), with the match clock and score at the time."
              : "FPL has no goal times, so the line moves once per match. Matches that kicked off together sit in a shaded band; each step there is that match's fair share of the swing, so levels inside a band are approximate."}{" "}
            Hover or tap the line for details.
          </InfoTip>
        </span>
        <span>{!finished && timeline.slotsLeft ? (() => {
          const toCome = timeline.slotsLeft - (playing.matches.length ? 1 : 0);
          const rest = `${toCome} kickoff${toCome === 1 ? "" : "s"} to come`;
          return playing.matches.length ? (toCome ? `On now · ${rest}` : "Last match on now") : `${rest.replace("to come", "still to come")}`;
        })() : timeline.points.some((p) => p.events?.length) ? "recorded live" : "after each match"}</span>
      </h2>
      <div className="wt" ref={ref} onMouseLeave={() => setHover(null)}>
        {w > 0 && (
          <svg width={w} height={H} role="img" aria-label={`${v.Poss("me")} win chance went from ${formatChance(steps[0].win)} at the deadline to ${formatChance(steps[n - 1].win)}${finished ? " at the end" : " now"}.`}>
            <defs>
              <clipPath id={`${clipId}-top`}><rect x={0} y={0} width={w} height={mid} /></clipPath>
              <clipPath id={`${clipId}-bot`}><rect x={0} y={mid} width={w} height={H} /></clipPath>
            </defs>
            {/* Mirrored scale: each edge is 100% for that side, the middle is a coin flip. */}
            {[0, 0.25, 0.75, 1].map((v) => (
              <g key={v}>
                <line className="wt-grid" x1={LEFT} x2={LEFT + innerW} y1={y(v)} y2={y(v)} />
                <text className={`wt-ylab ${v > 0.5 ? "me" : "them"}`} x={LEFT - 6} y={y(v) + 4} textAnchor="end">{Math.max(v, 1 - v) * 100}%</text>
              </g>
            ))}
            <text className="wt-side me" x={LEFT + 4} y={TOP - 8}>{v.Does("me", "win", "wins")}</text>
            <text className="wt-side them" x={LEFT + 4} y={y(0) - 6}>{v.Does("them", "win", "wins")}</text>
            {bands.map((b) => (
              <g key={`b${b.step}`}>
                <rect className="wt-band" x={b.x0} y={TOP} width={b.x1 - b.x0} height={H - TOP - BOTTOM} rx={4} />
              </g>
            ))}
            <path d={area} className="wt-area me" clipPath={`url(#${clipId}-top)`} />
            <path d={area} className="wt-area them" clipPath={`url(#${clipId}-bot)`} />
            <line className="wt-mid" x1={LEFT} x2={LEFT + innerW} y1={mid} y2={mid} />
            <text className="wt-ylab" x={LEFT - 6} y={mid + 4} textAnchor="end">50%</text>
            <path d={line} className="wt-line" />
            {left > 0 && <line className="wt-future" x1={end} x2={LEFT + innerW} y1={y(steps[n - 1].win)} y2={y(steps[n - 1].win)} />}

            {nodes.map((nd, i) => (
              <circle key={nd.key} cx={nd.x} cy={y(nd.win)} r={sel === i ? 6 : (nd.game || nd.moment) && nd.x !== xs(nd.step) ? 2.5 : 4}
                className={`wt-dot${steps[nd.step].now ? " now" : ""}${(nd.game || nd.moment) && nd.x !== xs(nd.step) ? " sub" : ""}`} />
            ))}
            {steps.map((s, i) => (
              <text key={`x${s.key}`} className="wt-xlab" x={xs(i)} y={H - BOTTOM + 26} textAnchor={i === 0 ? "start" : i === n - 1 && !left ? "end" : "middle"}>
                <tspan x={xs(i)}>{xLabel(i)[0]}</tspan>
                {xLabel(i)[1] && <tspan x={xs(i)} dy={13}>{xLabel(i)[1]}</tspan>}
              </text>
            ))}
            {jumps.map((i) => {
              const nd = nodes[i];
              const up = nd.win > nodes[i - 1].win;
              const m = moverFor(i, nd.win - nodes[i - 1].win)!;
              const ly = up ? Math.max(TOP + 10, y(nd.win) - 10) : Math.min(H - BOTTOM - 4, y(nd.win) + 18);
              const anchor = nd.x > LEFT + innerW * 0.8 ? "end" : "middle";
              return (
                <text key={`j${i}`} className={`wt-ann ${m.owner ?? m.side}`} x={anchor === "end" ? nd.x - 9 : nd.x} y={ly} textAnchor={anchor}>
                  {m.name} {moverPoints(m)}
                </text>
              );
            })}
            {/* Hover targets: one column per point, split halfway to its neighbours. */}
            {nodes.map((nd, i) => {
              const x0 = i === 0 ? LEFT : (nodes[i - 1].x + nd.x) / 2;
              const x1 = i === nn - 1 ? LEFT + innerW : (nd.x + nodes[i + 1].x) / 2;
              return (
                <rect key={`h${nd.key}`} x={x0} y={TOP} width={Math.max(1, x1 - x0)} height={H - TOP - BOTTOM + 34} className="wt-hit"
                  onMouseEnter={() => setHover(i)} onClick={() => setHover(i)} />
              );
            })}
          </svg>
        )}
      </div>
      <div className="wt-info" aria-live="polite">
        {w > 0 && (<>
          <b className="wt-when">{whenOf(sel)}</b>
          <span className="wt-what">
            {hn.movers.length > 0
              ? hn.movers.map((m) => <MoverLine key={m.name} m={m} />)
              : sel > 0 && !h.now && !hn.game
                ? <span className="muted">{hn.moment ? `${hn.moment.match} ${hn.moment.score}` : steps[hn.step].events?.length ? "Final whistle and bonus" : "No points for either team"}</span>
                : null}
            {h.now && (playing.matches.length
              ? <span className="muted">On now: {playing.matches.map((m) => `${m.match} ${m.minute}'`).join(" · ")}</span>
              : <span className="muted">No match on right now</span>)}
          </span>
          <span className="wt-chg num">
            {finished && lastNode
              ? <span className={hn.win > 0.5 ? "me" : hn.win < 0.5 ? "them" : undefined}>{hn.win === 0.5 ? "Draw" : v.spectator ? v.Does(hn.win > 0.5 ? "me" : "them", "won", "won") : hn.win > 0.5 ? "You won" : "You lost"}</span>
              : sel > 0
                ? <>{formatChance(nodes[sel - 1].win)} &rarr; <b className={hn.win > nodes[sel - 1].win ? "me" : hn.win < nodes[sel - 1].win ? "them" : undefined}>{hn.game && !lastNodeOfStep(sel) ? "≈" : ""}{formatChance(hn.win)}</b></>
                : <>{formatChance(hn.win)}</>}
            {!(finished && lastNode) && <span className="muted"> {v.does("me", "win", "wins")}</span>}
          </span>
          {(hn.moment || hn.game || (!h.now && h.matches.length > 0)) && (
            <span className="wt-where muted">{hn.moment ? hn.moment.match : hn.game ? `${hn.game.match} · one of ${hn.game.of} at that time` : h.matches.join(" · ")}</span>
          )}
        </>)}
      </div>
      {w > 0 && moments.length > 0 && (
        <div className="wt-moments">
          <h3>Key moments</h3>
          <ol>
            {moments.map((i) => {
              const nd = nodes[i];
              const up = nd.win > nodes[i - 1].win;
              return (
                <li key={nd.key}>
                  <button type="button" aria-pressed={sel === i} onClick={() => setHover(i)}>
                    <b className="wt-when">{whenOf(i)}</b>
                    <span className="wt-what">{nd.movers.slice(0, 2).map((m) => <MoverLine key={m.name} m={m} />)}</span>
                    <span className="wt-chg num">{formatChance(nodes[i - 1].win)} &rarr; <b className={up ? "me" : "them"}>{formatChance(nd.win)}</b></span>
                  </button>
                </li>
              );
            })}
          </ol>
        </div>
      )}
      <ol className="sr-only">
        {steps.map((s) => (
          <li key={s.key}>
            {s.now ? "Now" : s.kickoff ?? "Deadline"}: {formatChance(s.win)}. {s.movers.map((m) => `${m.name}${m.what ? ` ${m.what}` : ""} ${moverPoints(m)}${m.owner ? (m.owner === "me" ? " for you" : " for them") : ""}`).join(", ")}
          </li>
        ))}
      </ol>
    </section>
  );
}

/** "Haaland scores +8 (C)": a player, what they did and what it was worth to the matchup (− when it helped them). */
function MoverLine({ m }: { m: Point["movers"][number] }) {
  return (
    <span className="wt-mover">
      {m.name}{m.what && <span className="muted"> {m.what}</span>}{" "}
      <span className={m.owner ?? m.side}>{moverPoints(m)}</span>
    </span>
  );
}

/**
 * A player's points: signed by his own points, for the team that owns him (coloured by that team), with (C) when
 * captained. A player both teams own shows what he did to the gap instead (+ helped you).
 */
function moverPoints(m: Point["movers"][number]) {
  const d = m.owner && m.delta !== undefined ? m.delta : m.side === "me" ? m.points : -m.points;
  return `${d >= 0 ? "+" : "−"}${Math.abs(d)}${m.owner && m.mult === 2 ? " (C)" : m.owner && m.mult === 3 ? " (TC)" : ""}`;
}
