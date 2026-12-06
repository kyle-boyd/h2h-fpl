"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { announceNavigation } from "./NavPending";

interface Ev { id: number; deadline: string; finished: boolean }

const DATE: Intl.DateTimeFormatOptions = { weekday: "short", day: "numeric", month: "short" };

/**
 * Gameweek picker. Mouse and trackpad: a menu styled like the rest of the app. Touch: the phone's own picker
 * (easier to use there), at 16px so iOS does not zoom in when it opens.
 */
export default function GwPicker({ gw, events, hrefFor }: { gw: number; events: Ev[]; hrefFor: (gw: number) => string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(gw);
  const wrap = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLUListElement>(null);

  const go = (id: number) => {
    setOpen(false);
    if (id === gw) return;
    announceNavigation();
    router.push(hrefFor(id));
  };

  useEffect(() => {
    if (!open) return;
    setActive(gw);
    const onDown = (e: PointerEvent) => { if (!wrap.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open, gw]);

  // Keep the highlighted gameweek in view (and start with the current one centred).
  useEffect(() => {
    if (!open) return;
    list.current?.querySelector<HTMLElement>(`[data-gw="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [open, active]);
  useEffect(() => {
    if (open) list.current?.querySelector<HTMLElement>(`[data-gw="${gw}"]`)?.scrollIntoView({ block: "center" });
  }, [open, gw]);

  const ids = events.map((e) => e.id);
  const onKey = (e: React.KeyboardEvent) => {
    if (!open) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Enter" || e.key === " ") { e.preventDefault(); setOpen(true); }
      return;
    }
    const i = ids.indexOf(active);
    if (e.key === "Escape") { e.preventDefault(); setOpen(false); btn.current?.focus(); }
    else if (e.key === "Tab") setOpen(false);
    else if (e.key === "ArrowDown") { e.preventDefault(); setActive(ids[Math.min(ids.length - 1, i + 1)]); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive(ids[Math.max(0, i - 1)]); }
    else if (e.key === "Home") { e.preventDefault(); setActive(ids[0]); }
    else if (e.key === "End") { e.preventDefault(); setActive(ids[ids.length - 1]); }
    else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(active); }
  };

  const now = Date.now();
  const status = (e: Ev) =>
    e.finished ? "Finished" : Date.parse(e.deadline) <= now ? "Live" : new Date(e.deadline).toLocaleDateString(undefined, DATE);

  return (
    <div className="gwp" ref={wrap}>
      {/* Touch screens */}
      <label className="sr-only" htmlFor="gw-select">Gameweek</label>
      <select id="gw-select" className="gwp-native" value={gw} onChange={(e) => go(Number(e.target.value))}>
        {events.map((e) => <option key={e.id} value={e.id}>GW {e.id}</option>)}
      </select>

      {/* Mouse and trackpad */}
      <button
        ref={btn}
        type="button"
        className="gwp-btn"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`Gameweek ${gw}`}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={onKey}
      >
        GW {gw}
      </button>
      {open && (
        <ul
          ref={list}
          className="gwp-menu"
          role="listbox"
          aria-label="Gameweek"
          aria-activedescendant={`gwp-${active}`}
          tabIndex={-1}
          onKeyDown={onKey}
        >
          {events.map((e) => {
            const st = status(e);
            return (
              <li
                key={e.id}
                id={`gwp-${e.id}`}
                data-gw={e.id}
                role="option"
                aria-selected={e.id === gw}
                className={`${e.id === active ? "active" : ""}${st === "Live" ? " live" : ""}`}
                onPointerEnter={() => setActive(e.id)}
                onClick={() => go(e.id)}
              >
                <span>GW {e.id}</span>
                <small>{st}</small>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
