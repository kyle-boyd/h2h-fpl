"use client";

import { Analytics, type BeforeSendEvent } from "@vercel/analytics/next";

/**
 * Vercel Web Analytics (cookieless page views). The query string is dropped before sending, so team ids (?entry=,
 * ?me=) never reach the analytics; only ?mode= is kept, as it says which view was used.
 */
function strip(event: BeforeSendEvent): BeforeSendEvent {
  const url = new URL(event.url);
  const mode = url.searchParams.get("mode");
  url.search = mode ? `?mode=${mode}` : "";
  return { ...event, url: url.toString() };
}

export default function SiteAnalytics() {
  return <Analytics beforeSend={strip} />;
}
