"use client";

import { useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { announceNavigation } from "./NavPending";

/**
 * A table row that opens `href` when clicked anywhere. The team name inside stays a real link, for keyboards and
 * screen readers; this only widens the click target (a stretched link is unreliable on table rows in Safari).
 */
export default function LinkRow({ href, className, children }: { href: string; className?: string; children: ReactNode }) {
  const router = useRouter();
  return (
    <tr
      className={`${className ?? ""} link-row`.trim()}
      onClick={(e) => {
        if ((e.target as Element).closest("a")) return; // the name link handles itself
        if (e.metaKey || e.ctrlKey || e.shiftKey) { window.open(href, "_blank"); return; }
        announceNavigation();
        router.push(href);
      }}
    >
      {children}
    </tr>
  );
}
