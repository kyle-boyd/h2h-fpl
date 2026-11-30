import { NextResponse } from "next/server";
import { loadMatchup, ViewError } from "@/lib/matchup";

// JSON view of one matchup. The browser polls this (step 2) instead of calling FPL.
export async function GET(req: Request) {
  const u = new URL(req.url);
  const league = Number(u.searchParams.get("league"));
  const gw = Number(u.searchParams.get("gw"));
  const entryRaw = u.searchParams.get("entry");
  const entry = entryRaw && /^\d+$/.test(entryRaw) ? Number(entryRaw) : null;
  if (!Number.isInteger(league) || league <= 0 || !Number.isInteger(gw) || gw <= 0) {
    return NextResponse.json({ error: "league and gw must be positive integers" }, { status: 400 });
  }
  try {
    const view = await loadMatchup(league, gw, entry);
    return NextResponse.json(view, { headers: { "Cache-Control": "public, s-maxage=30, stale-while-revalidate=30" } });
  } catch (e) {
    const msg = e instanceof ViewError ? e.message : "Internal error";
    if (!(e instanceof ViewError)) console.error(e);
    return NextResponse.json({ error: msg }, { status: 502 });
  }
}
