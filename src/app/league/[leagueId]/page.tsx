import { notFound, redirect } from "next/navigation";
import { currentGw } from "@/lib/matchup";
import { viewHref } from "@/lib/urls";

export const dynamic = "force-dynamic";

export default async function LeagueRoot({
  params,
  searchParams,
}: {
  params: Promise<{ leagueId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { leagueId } = await params;
  if (!/^\d+$/.test(leagueId)) notFound();
  const sp = await searchParams;
  const entry = typeof sp.entry === "string" && /^\d+$/.test(sp.entry) ? Number(sp.entry) : null;
  const gw = await currentGw();
  redirect(viewHref(Number(leagueId), gw, { entry }));
}
