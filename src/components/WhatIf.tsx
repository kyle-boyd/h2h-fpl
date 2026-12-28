"use client";

import { createContext, useContext, useMemo, useState, type ReactNode } from "react";
import type { WhatIfData, WhatIfPlayer } from "@/lib/matchup";
import { RULES, type Pos } from "@/lib/fpl/model";
import { ASSIST_BPS, GOAL_BPS, formatChance, simulateTeams, winChance, type Forced } from "@/lib/fpl/sim";
import { voice as makeVoice, type Voice, type VoiceData } from "@/lib/voice";

type Kind = "goal" | "assist" | "cs";
interface Event { playerId: number; kind: Kind }

const KIND_TEXT: Record<Kind, string> = { goal: "scores", assist: "assists", cs: "keeps a clean sheet" };

interface Outcome { me: number; them: number; win: number }
interface Ctx {
  data: WhatIfData;
  byId: Map<number, WhatIfPlayer>;
  /** Row whose drawer is open ("side:playerId"), so a player listed twice opens once. */
  open: string | null;
  setOpen: (row: string | null) => void;
  events: Event[];
  toggle: (e: Event) => void;
  clear: () => void;
  base: Outcome;
  now: Outcome;
  v: Voice;
}
const WhatIfCtx = createContext<Ctx | null>(null);

function eventPoints(p: WhatIfPlayer, kind: Kind) {
  return kind === "goal" ? RULES.goal[p.pos] : kind === "assist" ? RULES.assist : RULES.cleanSheet[p.pos];
}

function eventBps(pos: Pos, kind: "goal" | "assist") {
  return kind === "goal" ? GOAL_BPS[pos] : ASSIST_BPS;
}

function toForced(events: Event[], byId: Map<number, WhatIfPlayer>): Forced {
  const f: Required<Forced> = { goalsAgainst: {}, noMoreGoals: [], noMoreScoring: [], extra: {}, extraBps: {}, mustPlay: [] };
  for (const e of events) {
    const p = byId.get(e.playerId);
    if (!p) continue;
    f.mustPlay.push(p.id);
    if (e.kind === "cs") {
      // Clean sheet points come from the simulation (needs 60 minutes and no goals against).
      f.noMoreGoals.push(p.ownKey);
      f.noMoreScoring.push(p.oppKey); // ...so the other team's attackers score nothing more
    } else {
      f.extra[p.id] = (f.extra[p.id] ?? 0) + eventPoints(p, e.kind);
      f.extraBps[p.id] = (f.extraBps[p.id] ?? 0) + eventBps(p.pos, e.kind);
      f.goalsAgainst[p.oppKey] = (f.goalsAgainst[p.oppKey] ?? 0) + 1; // a goal or assist means the other team concedes
    }
  }
  return f;
}

function run(data: WhatIfData, forced: Forced): Outcome {
  const [a, b] = simulateTeams(data.teams, data.runs, data.seed, forced);
  return { me: Math.round(a.mean), them: Math.round(b.mean), win: winChance(a, b) };
}

/** Holds the live what-if scenario; re-runs the simulation in the browser when it changes. */
export function WhatIfProvider({ data, voice, children }: { data: WhatIfData | null; voice?: VoiceData; children: ReactNode }) {
  const [open, setOpen] = useState<string | null>(null);
  const [rawEvents, setEvents] = useState<Event[]>([]);
  const byId = useMemo(() => new Map((data?.players ?? []).map((p) => [p.id, p])), [data]);
  // After a live refresh, drop events for players whose game has ended.
  const events = useMemo(() => rawEvents.filter((e) => byId.has(e.playerId)), [rawEvents, byId]);
  const base = useMemo(() => (data ? run(data, {}) : null), [data]);
  const now = useMemo(() => (data && events.length ? run(data, toForced(events, byId)) : base), [data, events, byId, base]);

  if (!data || !base || !now) return <>{children}</>;
  const toggle = (e: Event) =>
    setEvents((xs) =>
      xs.some((x) => x.playerId === e.playerId && x.kind === e.kind)
        ? xs.filter((x) => !(x.playerId === e.playerId && x.kind === e.kind))
        : [...xs, e],
    );
  return (
    <WhatIfCtx.Provider value={{ data, byId, open, setOpen, events, toggle, clear: () => setEvents([]), base, now, v: makeVoice(voice) }}>
      {children}
    </WhatIfCtx.Provider>
  );
}

/** Small "What if" button next to a player's name. Renders nothing if he has nothing left to play. */
export function WhatIfToggle({ playerId, name, row }: { playerId: number; name: string; row: string }) {
  const c = useContext(WhatIfCtx);
  if (!c || !c.byId.has(playerId)) return null;
  const isOpen = c.open === row;
  const active = c.events.some((e) => e.playerId === playerId);
  return (
    <button
      type="button"
      className={`whatif-btn${active ? " active" : ""}`}
      aria-expanded={isOpen}
      aria-label={`What if ${name} scores, assists or keeps a clean sheet`}
      onClick={() => c.setOpen(isOpen ? null : row)}
    >
      What if?
    </button>
  );
}

const diffText = (a: number, b: number) => (a === b ? `${a}` : `${a} → ${b}`);

/** Full-width drawer under a player row with the event buttons and their effect. */
export function WhatIfDrawer({ playerId, row }: { playerId: number; row: string }) {
  const c = useContext(WhatIfCtx);
  if (!c || c.open !== row) return null;
  const p = c.byId.get(playerId)!;
  const has = (k: Kind) => c.events.some((e) => e.playerId === playerId && e.kind === k);
  // A clean sheet and a goal against the same team cannot both happen.
  const goalAgainstOwn = c.events.some((e) => e.kind !== "cs" && c.byId.get(e.playerId)?.oppKey === p.ownKey);
  const csForOpp = c.events.some((e) => e.kind === "cs" && c.byId.get(e.playerId)?.ownKey === p.oppKey);

  const kinds: { k: Kind; label: string; disabled: string | null }[] = [
    { k: "goal", label: `Scores (+${RULES.goal[p.pos]})`, disabled: csForOpp ? `${p.oppShort} keep a clean sheet in this scenario` : null },
    { k: "assist", label: `Assists (+${RULES.assist})`, disabled: csForOpp ? `${p.oppShort} keep a clean sheet in this scenario` : null },
  ];
  if (RULES.cleanSheet[p.pos] > 0)
    kinds.push({
      k: "cs",
      label: `Clean sheet (+${RULES.cleanSheet[p.pos]})`,
      disabled: !p.csPossible ? `${p.teamShort} have already conceded` : goalAgainstOwn ? `${p.teamShort} concede in this scenario` : null,
    });

  const gapEffect = (k: Kind) => eventPoints(p, k) * ((p.multMe ?? 0) - (p.multThem ?? 0));
  const benchNote =
    p.multMe === 0 ? `He is on ${c.v.poss("me")} bench: his points only count if he is autosubbed on.` :
    p.multThem === 0 ? `He is on ${c.v.poss("them")} bench: his points only count if he is autosubbed on.` :
    p.multMe !== null && p.multThem !== null && p.multMe === p.multThem ? "Both teams have him at the same multiplier, so his own points cancel out." :
    null;

  return (
    <div className="whatif-drawer" role="group" aria-label={`What if for ${p.name}`}>
      <div className="whatif-kinds">
        {kinds.map(({ k, label, disabled }) => (
          <button
            key={k}
            type="button"
            aria-pressed={has(k)}
            disabled={!!disabled && !has(k)}
            title={disabled ?? undefined}
            onClick={() => c.toggle({ playerId, kind: k })}
          >
            {label}
            {gapEffect(k) !== 0 && (
              <span className={gapEffect(k) > 0 ? "net-pos" : "net-neg"}>
                {" "}{gapEffect(k) > 0 ? `+${gapEffect(k)} ${c.v.obj("me")}` : `+${-gapEffect(k)} ${c.v.obj("them")}`}
              </span>
            )}
          </button>
        ))}
      </div>
      {kinds.filter((x) => x.disabled && !has(x.k)).map((x) => (
        <p key={x.k} className="small muted">No {x.k === "cs" ? "clean sheet" : x.k}: {x.disabled}.</p>
      ))}
      {benchNote && <p className="small muted">{benchNote}</p>}
      <ScenarioResult />
    </div>
  );
}

function ScenarioResult() {
  const c = useContext(WhatIfCtx)!;
  if (c.events.length === 0) return <p className="small muted">Pick an event to see how the matchup moves.</p>;
  const parts = c.events.map((e) => `${c.byId.get(e.playerId)?.name} ${KIND_TEXT[e.kind]}`);
  const scenario = parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : parts[0];
  return (
    <div className="whatif-result">
      <p className="small"><strong>If {scenario}:</strong></p>
      <ul className="facts">
        <li><span>{c.v.Poss("me")} projected final</span><span className="num">{diffText(c.base.me, c.now.me)}</span></li>
        <li><span>{c.v.Poss("them")} projected final</span><span className="num">{diffText(c.base.them, c.now.them)}</span></li>
        <li>
          <span>Chance {c.v.does("me", "win", "wins")}</span>
          <strong className="num">{formatChance(c.base.win)} → {formatChance(c.now.win)}</strong>
        </li>
      </ul>
      <p className="small muted">
        Includes knock-on effects: a goal costs the other side&apos;s defenders and keeper their clean sheet; a clean
        sheet covers the whole defence. <button type="button" className="linklike" onClick={c.clear}>Clear what-ifs</button>
      </p>
    </div>
  );
}

/** Right-column summary, so the scenario is visible wherever you scrolled. */
export function WhatIfSummary() {
  const c = useContext(WhatIfCtx);
  if (!c) return null;
  return (
    <section className="panel" aria-label="What if">
      <h2>What if</h2>
      {c.events.length === 0 ? (
        <p className="small muted">
          Tap <strong>What if?</strong> on any player still to play to see what a goal, assist or clean sheet would do
          to the matchup.
        </p>
      ) : (
        <ScenarioResult />
      )}
    </section>
  );
}
