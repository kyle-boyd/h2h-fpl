import { NextResponse } from "next/server";
import { loadBootstrap } from "@/lib/matchup";
import { recordingSummary } from "@/lib/recorder";

export const dynamic = "force-dynamic";

/** Read-only: how much of a gameweek has been recorded. /api/record/status?gw=14 (default: current). */
export async function GET(req: Request) {
  try {
    const override = Number(new URL(req.url).searchParams.get("gw"));
    const boot = await loadBootstrap();
    const gw = Number.isInteger(override) && override > 0 ? override : boot.events.find((e) => e.isCurrent)?.id ?? 1;
    return NextResponse.json(await recordingSummary(gw));
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "failed" }, { status: 502 });
  }
}
