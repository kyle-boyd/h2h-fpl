"use client";

import { Analytics, type BeforeSendEvent } from "@vercel/analytics/next";
import { SpeedInsights } from "@vercel/speed-insights/next";

/**
 * Vercel Web Analytics (cookieless page views) and Speed Insights (load times on visitors' real devices). The
 * query string is dropped before sending, so team ids (?entry=, ?me=) never reach either; only ?mode= is kept, as
 * it says which view was used.
 */
function stripUrl(href: string): string {
  const url = new URL(href);
  const mode = url.searchParams.get("mode");
  url.search = mode ? `?mode=${mode}` : "";
  return url.toString();
}

export default function SiteAnalytics() {
  return (
    <>
      <Analytics beforeSend={(e: BeforeSendEvent) => ({ ...e, url: stripUrl(e.url) })} />
      <SpeedInsights beforeSend={(e) => ({ ...e, url: stripUrl(e.url) })} />
    </>
  );
}
