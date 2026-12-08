import Link from "next/link";
import type { ViewErrorKind } from "@/lib/matchup";

interface Action { href: string; label: string; reload?: boolean }

/**
 * A failed page in plain words, always with a way out. Which buttons show depends on what went wrong: a wrong
 * league offers a new one, a missing week the current one, an FPL outage a retry.
 */
export default function ErrorPanel({
  title,
  message,
  kind,
  leagueId,
  entry,
  retryHref,
}: {
  title: string;
  message: string;
  kind: ViewErrorKind | "unknown";
  leagueId: number | null;
  entry?: number | null;
  retryHref: string;
}) {
  const current: Action | null = leagueId ? { href: `/league/${leagueId}${entry ? `?entry=${entry}` : ""}`, label: "Go to the current gameweek" } : null;
  const retry: Action = { href: retryHref, label: "Try again", reload: true };
  const home: Action = { href: "/", label: "Enter a different league" };
  const actions = (
    kind === "league" ? [home]
    : kind === "gw" ? [current, home]
    : kind === "fpl" ? [retry, current]
    : [retry, current, home]
  ).filter((a): a is Action => !!a);
  return (
    <div className="error" role="alert">
      <strong>{title}</strong>
      <p>{message}</p>
      <p className="error-actions">
        {actions.map((a, i) =>
          a.reload ? (
            // A full reload, so a retry really asks again rather than reusing what the browser kept.
            <a key={a.label} className={i === 0 ? "btn" : "btn ghost"} href={a.href}>{a.label}</a>
          ) : (
            <Link key={a.label} className={i === 0 ? "btn" : "btn ghost"} href={a.href}>{a.label}</Link>
          ),
        )}
      </p>
    </div>
  );
}
