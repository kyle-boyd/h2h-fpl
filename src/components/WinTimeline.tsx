"use client";

import { useEffect, useRef, useState } from "react";
import type { MatchupView } from "@/lib/matchup";
import { formatChance } from "@/lib/fpl/sim";

type Tl = NonNullable<MatchupView["timeline"]>;
interface Step {
  key: string;
  kickoff: string | null;
  win: number;
  matches: string[];
  movers: Tl["points"][number]["movers"];
  now?: boolean;
}

const DAY: Intl.DateTimeFormatOptions = { weekday: "short" };
const TIME: Intl.DateTimeFormatOptions = { hour: "numeric", minute: "2-digit" };
const H = 226, TOP = 22, BOTTOM = 46, LEFT = 40, RIGHT = 14;

/** Your win chance through the gameweek, one step per kickoff slot, shaded by who it favours. */
export default function WinTimeline({ timeline, finished }: { timeline: Tl; finished: boolean }) {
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
  if (timeline.now !== null) steps.push({ key: "now", kickoff: null, win: timeline.now, matches: [], movers: [], now: true });
  const n = steps.length;
  const innerW = Math.max(0, w - LEFT - RIGHT);
  const left = timeline.slotsLeft > 0 && !finished ? 1 : 0; // room for "still to play" after now
  const xs = (i: number) => LEFT + (n + left > 1 ? (i / (n - 1 + left)) * innerW : 0);
  const y = (v: number) => TOP + (1 - v) * (H - TOP - BOTTOM);
  const mid = y(0.5);

  // Step-after path: hold each value until the next slot, then jump.
  let line = `M ${xs(0)} ${y(steps[0].win)}`;
  for (let i = 1; i < n; i++) line += ` H ${xs(i)} V ${y(steps[i].win)}`;
  const end = finished ? xs(n - 1) : xs(n - 1) + (left ? innerW / (n - 1 + left) / 3 : 0);
  line += ` H ${end}`;
  const area = `${line} V ${mid} H ${xs(0)} Z`;

  // Label the biggest swings (at most three, and only if they moved it by 10 points or more).
  const jumps = steps
    .map((s, i) => ({ i, d: i > 0 && !s.now ? s.win - steps[i - 1].win : 0 }))
    .filter((j) => Math.abs(j.d) >= 0.1 && steps[j.i].movers.length)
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
  const sel = hover ?? n - 1;
  const h = steps[sel];
  const clipId = "wt-clip";

  return (
    <section className="panel" aria-label="Win chance through the gameweek">
      <h2>
        Win chance through the week{" "}
        <span>{finished ? "after each kickoff slot" : timeline.slotsLeft ? `${timeline.slotsLeft} slot${timeline.slotsLeft === 1 ? "" : "s"} still to play` : "after each kickoff slot"}</span>
      </h2>
      <div className="wt" ref={ref} onMouseLeave={() => setHover(null)}>
        {w > 0 && (
          <svg width={w} height={H} role="img" aria-label={`Your win chance went from ${formatChance(steps[0].win)} at the deadline to ${formatChance(steps[n - 1].win)}${finished ? " at the end" : " now"}.`}>
            <defs>
              <clipPath id={`${clipId}-top`}><rect x={0} y={0} width={w} height={mid} /></clipPath>
              <clipPath id={`${clipId}-bot`}><rect x={0} y={mid} width={w} height={H} /></clipPath>
            </defs>
            {[0, 0.25, 0.75, 1].map((v) => (
              <g key={v}>
                <line className="wt-grid" x1={LEFT} x2={LEFT + innerW} y1={y(v)} y2={y(v)} />
                <text className="wt-ylab" x={LEFT - 6} y={y(v) + 4} textAnchor="end">{v * 100}%</text>
              </g>
            ))}
            <text className="wt-side me" x={LEFT + 4} y={TOP - 8}>You win</text>
            <text className="wt-side them" x={LEFT + 4} y={y(0) - 6}>They win</text>
            <path d={area} className="wt-area me" clipPath={`url(#${clipId}-top)`} />
            <path d={area} className="wt-area them" clipPath={`url(#${clipId}-bot)`} />
            <line className="wt-mid" x1={LEFT} x2={LEFT + innerW} y1={mid} y2={mid} />
            <text className="wt-ylab" x={LEFT - 6} y={mid + 4} textAnchor="end">50%</text>
            <path d={line} className="wt-line" />
            {left > 0 && <line className="wt-future" x1={end} x2={LEFT + innerW} y1={y(steps[n - 1].win)} y2={y(steps[n - 1].win)} />}

            {steps.map((s, i) => (
              <g key={s.key}>
                <circle cx={xs(i)} cy={y(s.win)} r={sel === i ? 6 : 4} className={`wt-dot${s.now ? " now" : ""}`} />
                <text className="wt-xlab" x={xs(i)} y={H - BOTTOM + 26} textAnchor={i === 0 ? "start" : i === n - 1 && !left ? "end" : "middle"}>
                  <tspan x={xs(i)}>{xLabel(i)[0]}</tspan>
                  {xLabel(i)[1] && <tspan x={xs(i)} dy={13}>{xLabel(i)[1]}</tspan>}
                </text>
              </g>
            ))}
            {jumps.map((i) => {
              const s = steps[i], m = s.movers[0];
              const up = s.win > steps[i - 1].win;
              const ly = up ? Math.max(TOP + 10, y(s.win) - 10) : Math.min(H - BOTTOM - 4, y(s.win) + 18);
              const anchor = xs(i) > LEFT + innerW * 0.8 ? "end" : "middle";
              return (
                <text key={`j${i}`} className={`wt-ann ${m.side}`} x={anchor === "end" ? xs(i) - 9 : xs(i)} y={ly} textAnchor={anchor}>
                  {m.name} {m.side === "me" ? "+" : "−"}{m.points}
                </text>
              );
            })}
            {/* Hover targets: one column per step. */}
            {steps.map((s, i) => {
              const half = n > 1 ? innerW / (n - 1 + left) / 2 : innerW;
              return (
                <rect key={`h${s.key}`} x={Math.max(LEFT, xs(i) - half)} y={TOP} width={half * 2} height={H - TOP - BOTTOM + 34} className="wt-hit"
                  onMouseEnter={() => setHover(i)} onClick={() => setHover(i)} />
              );
            })}
          </svg>
        )}
      </div>
      <div className="wt-info" aria-live="polite">
        {w > 0 && (<>
        <b>{h.now ? "Now" : h.kickoff ? `After ${fmtDay(h.kickoff)} ${fmtTime(h.kickoff)}` : "At the deadline"}</b>
        <span className="num" style={{ color: h.win > 0.5 ? "var(--me-ink)" : h.win < 0.5 ? "var(--them-ink)" : undefined }}>
          {finished && sel === n - 1 ? (h.win > 0.5 ? "You won" : h.win < 0.5 ? "You lost" : "Draw") : `${formatChance(h.win)} you win`}
        </span>
        {h.matches.length > 0 && <span className="muted">{h.matches.join(" · ")}</span>}
        {h.movers.map((m) => (
          <span key={m.name} className={m.side}>{m.name} {m.side === "me" ? "+" : "−"}{m.points}</span>
        ))}
        {sel > 0 && !h.now && h.movers.length === 0 && <span className="muted">No points for either team</span>}
        </>)}
      </div>
      <ol className="sr-only">
        {steps.map((s) => (
          <li key={s.key}>
            {s.now ? "Now" : s.kickoff ?? "Deadline"}: {formatChance(s.win)}. {s.movers.map((m) => `${m.name} ${m.side === "me" ? "+" : "−"}${m.points}`).join(", ")}
          </li>
        ))}
      </ol>
      <p className="small muted" style={{ margin: "6px 0 0" }}>
        FPL gives points per match, not when in the match they came, so the line moves once per kickoff slot. Each step
        re-runs the simulation with the finished matches fixed{finished ? "" : " and the rest still to play"}. Labels show who
        moved the gap most; hover or tap a step for details.
      </p>
    </section>
  );
}
