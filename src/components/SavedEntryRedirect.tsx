"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { entryStorageKey, readStorage, seasonHref } from "@/lib/urls";

/** Season page opened without ?entry=: use the team saved on this browser, if any. */
export default function SavedEntryRedirect({ leagueId, validIds }: { leagueId: number; validIds: number[] }) {
  const router = useRouter();
  useEffect(() => {
    const saved = Number(readStorage(entryStorageKey(leagueId)));
    if (saved && validIds.includes(saved)) router.replace(seasonHref(leagueId, saved));
  }, [leagueId, validIds, router]);
  return null;
}
