"use client";

import { useEffect, useState } from "react";

const DEFAULT: Intl.DateTimeFormatOptions = { weekday: "short", hour: "numeric", minute: "2-digit" };
export const LONG: Intl.DateTimeFormatOptions = {
  weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short",
};

/**
 * Formats a time in the viewer's own timezone. Rendered only after mount: the
 * server runs in UTC, and formatting there would not match the browser.
 */
export default function LocalTime({ iso, opts = DEFAULT, fallback = "" }: { iso: string; opts?: Intl.DateTimeFormatOptions; fallback?: string }) {
  const [text, setText] = useState(fallback);
  useEffect(() => {
    setText(new Date(iso).toLocaleString(undefined, opts));
  }, [iso, opts]);
  return <time dateTime={iso}>{text}</time>;
}
