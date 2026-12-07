import { NextResponse } from "next/server";
import { loadBootstrap } from "@/lib/matchup";
import { FplError } from "@/lib/fpl/client";
import { recordTick } from "@/lib/recorder";
import { getStore } from "@/lib/store";

export const dynamic = "force-dynamic";

/**
 * Called every few minutes by cron-job.org. Needs the CRON_SECRET, as
 * "Authorization: Bearer <secret>" (preferred) or ?key=<secret>.
 * Records the current gameweek; ?gw= overrides it.
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return NextResponse.json({ error: "CRON_SECRET is not set on the server" }, { status: 500 });
  const u = new URL(req.url);
  const given = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? u.searchParams.get("key");
  if (given !== secret) return NextResponse.json({ error: "unauthorised" }, { status: 401 });
  if (process.env.VERCEL && getStore().kind === "file")
    return NextResponse.json({ error: "No Upstash database connected (KV_REST_API_URL / KV_REST_API_TOKEN missing)" }, { status: 500 });

  try {
    const boot = await loadBootstrap();
    const override = Number(u.searchParams.get("gw"));
    const cur = boot.events.find((e) => e.isCurrent);
    const gw = Number.isInteger(override) && override > 0 ? override : cur && !cur.finished ? cur.id : null;
    if (gw === null) return NextResponse.json({ gw: null, status: "idle: no gameweek in progress" });
    return NextResponse.json(await recordTick(gw));
  } catch (e) {
    // FPL down or mid-update (it serves a holding page while processing a gameweek). Nothing is written on a
    // failed call and the next call records everything that changed since, so this is not worth an alert: answer
    // 200 so cron-job.org only emails about failures that need fixing (Upstash, bugs).
    if (e instanceof FplError) {
      console.warn("[record] skipped, FPL unavailable", e.status, e.path);
      return NextResponse.json({ status: `skipped: FPL unavailable (${e.status || "network"} on ${e.path}); the next call catches up` });
    }
    console.error("[record]", e);
    return NextResponse.json({ error: e instanceof Error ? e.message : "failed" }, { status: 502 });
  }
}
