"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { PrefetchKind } from "next/dist/client/components/router-reducer/router-reducer-types";

const APP_PAGE = /^\/league\/\d+(\/|$)/;
const HOVER_MS = 60; // ignore the pointer just passing over
const FRESH_MS = 30_000; // matches staleTimes in next.config

/**
 * Start loading a page as soon as someone shows intent to open it: hovering a link (mouse) or touching it (phone).
 * Hovering usually comes 150–400 ms before the click, so most of the server's work is done by the time they click.
 * Only on intent, not for every link on screen, so the FPL API and the server are not asked for pages nobody opens.
 */
export default function PrefetchOnIntent() {
  const router = useRouter();
  useEffect(() => {
    const done = new Map<string, number>();
    let timer: ReturnType<typeof setTimeout> | undefined;

    const hrefOf = (t: EventTarget | null): string | null => {
      const el = t as Element | null;
      if (!el?.closest) return null;
      // Table rows that act as links carry their real link in the name cell.
      const a = (el.closest("a[href]") ?? el.closest("tr.link-row")?.querySelector("a[href]")) as HTMLAnchorElement | null;
      if (!a || (a.target && a.target !== "_self")) return null;
      const url = new URL(a.href, location.href);
      if (url.origin !== location.origin || !APP_PAGE.test(url.pathname)) return null;
      const href = url.pathname + url.search;
      return href === location.pathname + location.search ? null : href;
    };
    const go = (href: string) => {
      const last = done.get(href);
      if (last && Date.now() - last < FRESH_MS) return;
      done.set(href, Date.now());
      router.prefetch(href, { kind: PrefetchKind.FULL });
    };

    const onOver = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      const href = hrefOf(e.target);
      clearTimeout(timer);
      if (href) timer = setTimeout(() => go(href), HOVER_MS);
    };
    const onTouch = (e: TouchEvent) => {
      const href = hrefOf(e.target);
      if (href) go(href);
    };
    document.addEventListener("pointerover", onOver);
    document.addEventListener("touchstart", onTouch, { passive: true });
    return () => {
      clearTimeout(timer);
      document.removeEventListener("pointerover", onOver);
      document.removeEventListener("touchstart", onTouch);
    };
  }, [router]);
  return null;
}
