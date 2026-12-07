"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import InfoTip from "./InfoTip";

interface Side {
  label: string;
  samples: Float64Array;
  mean: number;
  p10: number;
  p90: number;
}

const BIN = 2; // points per bar
const H = 150, TOP = 22, BOTTOM = 24, PAD = 8;
const RANGE_ROW = 18; // height of each likely-range bar under the plot

/**
 * How each team's score is spread across the simulated gameweeks: one outline per team on a shared score axis,
 * so the overlap shows how close the matchup is. Under it, each team's likely range (middle 80%) and average.
 */
export default function ScoreRangeChart({ me, them, runs }: { me: Side; them: Side; runs: number }) {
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

  const data = useMemo(() => {
    const all = [...me.samples, ...them.samples].sort((a, b) => a - b);
    const q = (p: number) => all[Math.min(all.length - 1, Math.floor(p * all.length))];
    const lo = Math.floor(q(0.005) / BIN) * BIN;
    const hi = Math.ceil(q(0.995) / BIN) * BIN + BIN;
    const nb = Math.max(1, (hi - lo) / BIN);
    const hist = (s: Float64Array) => {
      const c = new Array<number>(nb).fill(0);
      for (const x of s) {
        const i = Math.floor((x - lo) / BIN);
        if (i >= 0 && i < nb) c[i]++;
      }
      return c.map((k) => k / s.length);
    };
    // Percentile of each bar: share of weeks below it plus half of those on it (mid-rank), so the bar holding the
    // median reads 50th.
    const pctl = (h: number[]) => {
      let below = 0;
      return h.map((s) => { const p = below + s / 2; below += s; return p; });
    };
    const a = hist(me.samples), b = hist(them.samples);
    return { lo, hi, nb, a, b, pa: pctl(a), pb: pctl(b) };
  }, [me.samples, them.samples]);

  const plotH = H - TOP - BOTTOM;
  const innerW = Math.max(0, w - 2 * PAD);
  const x = (score: number) => PAD + ((score - data.lo) / (data.hi - data.lo)) * innerW;
  const maxShare = Math.max(...data.a, ...data.b, 0.001);
  const y = (share: number) => TOP + plotH - (share / maxShare) * plotH;

  // Step outline of a histogram, closed to the baseline for the fill.
  const path = (h: number[], closed: boolean) => {
    let d = `M${x(data.lo)},${y(0)}`;
    h.forEach((s, i) => {
      d += ` L${x(data.lo + i * BIN)},${y(s)} L${x(data.lo + (i + 1) * BIN)},${y(s)}`;
    });
    d += ` L${x(data.hi)},${y(0)}`;
    return closed ? `${d} Z` : d;
  };

  const step = data.hi - data.lo > 60 ? 20 : 10;
  const ticks: number[] = [];
  for (let t = Math.ceil(data.lo / step) * step; t <= data.hi; t += step) ticks.push(t);

  // Label each outline at its peak, nudged apart if the peaks are close.
  const peak = (h: number[]) => h.indexOf(Math.max(...h));
  const pa = peak(data.a), pb = peak(data.b);
  let lxA = x(data.lo + (pa + 0.5) * BIN), lxB = x(data.lo + (pb + 0.5) * BIN);
  if (Math.abs(lxA - lxB) < 70) { const mid = (lxA + lxB) / 2; const s = lxA <= lxB ? -1 : 1; lxA = mid + s * 35; lxB = mid - s * 35; }
  const clampX = (v: number) => Math.max(PAD + 24, Math.min(w - PAD - 24, v));

  const onMove = (e: React.PointerEvent<SVGRectElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const i = Math.floor(((e.clientX - r.left) / r.width) * data.nb);
    setHover(Math.max(0, Math.min(data.nb - 1, i)));
  };

  const ordinal = (n: number) => {
    const s = ["th", "st", "nd", "rd"], v = n % 100;
    return n + (s[(v - 20) % 10] || s[v] || s[0]);
  };
  // "1st" and "99th" at the ends: below 1 or above 99 reads as never/always, which a simulation cannot promise.
  const pctile = (p: number) => `${ordinal(Math.min(99, Math.max(1, Math.round(p * 100))))} percentile`;
  const hb = hover;

  return (
    <section className="panel" aria-label="Likely scores">
      <h2>
        <span>
          Likely scores
          <InfoTip label="How to read this chart" align="left">
            Each outline shows how often a team scored each total across {runs.toLocaleString()} simulated gameweeks: the
            taller, the more likely. Where the outlines overlap, either team can win. The bars underneath run from the
            10th to the 90th percentile, and the dot is the average. Hovering a score gives its percentile for each team:
            the share of simulated weeks in which that team scored less. Changes in your plan update it.
          </InfoTip>
        </span>
        <span className="src-legend" aria-hidden="true">
          <span><i className="me" />{me.label}</span>
          <span><i className="them" />{them.label}</span>
        </span>
      </h2>
      <div className="src" ref={ref} onPointerLeave={() => setHover(null)}>
        {w > 0 && (
          <svg width={w} height={H + 2 * RANGE_ROW + 6} role="img"
            aria-label={`${me.label}: likely ${Math.round(me.p10)} to ${Math.round(me.p90)}, average ${Math.round(me.mean)}. ${them.label}: likely ${Math.round(them.p10)} to ${Math.round(them.p90)}, average ${Math.round(them.mean)}.`}>
            {ticks.map((t) => (
              <g key={t}>
                <line className="src-grid" x1={x(t)} x2={x(t)} y1={TOP - 6} y2={H - BOTTOM} />
                <text className="src-xlab" x={x(t)} y={H - BOTTOM + 15} textAnchor="middle">{t}</text>
              </g>
            ))}
            <line className="src-base" x1={PAD} x2={w - PAD} y1={y(0)} y2={y(0)} />
            {hb !== null && (
              <rect className="src-hl" x={x(data.lo + hb * BIN)} width={Math.max(1, x(data.lo + BIN) - x(data.lo))} y={TOP - 6} height={plotH + 6} />
            )}
            <path className="src-area them" d={path(data.b, true)} />
            <path className="src-area me" d={path(data.a, true)} />
            <path className="src-line them" d={path(data.b, false)} />
            <path className="src-line me" d={path(data.a, false)} />
            <text className="src-lab" x={clampX(lxA)} y={Math.max(12, y(data.a[pa]) - 6)} textAnchor="middle">{me.label}</text>
            <text className="src-lab" x={clampX(lxB)} y={Math.max(12, y(data.b[pb]) - 6)} textAnchor="middle">{them.label}</text>

            {/* Likely range (p10–p90) and average for each team */}
            {[me, them].map((s, k) => {
              const cy = H + k * RANGE_ROW + 6;
              return (
                <g key={k}>
                  <line className={`src-range ${k ? "them" : "me"}`} x1={x(s.p10)} x2={x(s.p90)} y1={cy} y2={cy} />
                  <circle className={`src-mean ${k ? "them" : "me"}`} cx={x(s.mean)} cy={cy} r={5} />
                  <text className="src-rlab" x={x(s.p10) - 6} y={cy + 4} textAnchor="end">{Math.round(s.p10)}</text>
                  <text className="src-rlab" x={x(s.p90) + 6} y={cy + 4}>{Math.round(s.p90)}</text>
                </g>
              );
            })}

            <rect x={PAD} y={0} width={innerW} height={H} fill="transparent" onPointerMove={onMove} onPointerDown={onMove} />
          </svg>
        )}
      </div>
      <div className="wt-info" aria-live="polite">
        {w > 0 && (hb === null ? (
          <span className="muted">
            Average <b className="num">{Math.round(me.mean)}</b> v <b className="num">{Math.round(them.mean)}</b>. Hover or tap the chart to see where a score ranks for each team.
          </span>
        ) : (
          <>
            <strong className="num">{data.lo + hb * BIN}–{data.lo + hb * BIN + BIN - 1} pts</strong>
            <span className="me">{me.label}: {pctile(data.pa[hb])}</span>
            <span className="them">{them.label}: {pctile(data.pb[hb])}</span>
          </>
        ))}
      </div>
    </section>
  );
}
