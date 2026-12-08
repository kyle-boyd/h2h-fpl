"use client";

import Link from "next/link";
import { useEffect } from "react";

/** Last resort for an unexpected crash: say so plainly and offer a way back. */
export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => console.error(error), [error]);
  return (
    <div className="error" role="alert">
      <strong>Something went wrong</strong>
      <p>This page hit an error on our side. Trying again usually fixes it.</p>
      <p className="error-actions">
        <button type="button" className="btn" onClick={() => reset()}>Try again</button>
        <Link className="btn ghost" href="/">Go to the start page</Link>
      </p>
    </div>
  );
}
