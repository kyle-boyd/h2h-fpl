"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import MatchupSkeleton from "./MatchupSkeleton";
import { markNavStart } from "./TimingReadout";

const EVENT = "fpl:navigating";
const MATCHUP_PAGE = /^\/league\/\d+\/gw\/\d+$/;

/** Call before a programmatic router.push to a matchup page (selects, keyboard), so the skeleton shows at once. */
export function announceNavigation() {
  window.dispatchEvent(new Event(EVENT));
}

/**
 * Building a matchup takes about a second on the server, and Next keeps the old page on screen until the new one
 * has fully arrived. So the moment someone clicks through to another matchup, gameweek or mode, swap the page body
 * for a skeleton; it goes when the new URL is in place. The top bar stays, so the controls do not jump.
 */
export default function NavPending() {
  const pathname = usePathname();
  const search = useSearchParams().toString();
  const [pending, setPending] = useState(false);

  useEffect(() => setPending(false), [pathname, search]);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || (a.target && a.target !== "_self") || a.hasAttribute("download")) return;
      const url = new URL(a.href, location.href);
      if (url.origin !== location.origin || !MATCHUP_PAGE.test(url.pathname)) return;
      if (url.pathname + url.search === location.pathname + location.search) return;
      soon();
    };
    // Wait a beat first: a page that was prefetched or recently seen swaps in within that time, with no skeleton flash.
    let t: ReturnType<typeof setTimeout> | undefined;
    const from = () => location.pathname + location.search;
    const soon = () => {
      markNavStart();
      clearTimeout(t);
      const at = from();
      t = setTimeout(() => { if (from() === at) setPending(true); }, 120);
    };
    const onAnnounce = () => soon();
    document.addEventListener("click", onClick);
    window.addEventListener(EVENT, onAnnounce);
    return () => {
      clearTimeout(t);
      document.removeEventListener("click", onClick);
      window.removeEventListener(EVENT, onAnnounce);
    };
  }, []);

  // Safety net: never leave the skeleton up if a navigation fails.
  useEffect(() => {
    if (!pending) return;
    const t = setTimeout(() => setPending(false), 15_000);
    return () => clearTimeout(t);
  }, [pending]);

  useEffect(() => {
    document.body.toggleAttribute("data-nav-pending", pending);
  }, [pending]);

  return pending ? <MatchupSkeleton /> : null;
}
