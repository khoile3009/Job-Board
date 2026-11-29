// Daily job, called by Vercel Cron with `Authorization: Bearer $CRON_SECRET`.

import { NextResponse, type NextRequest } from "next/server";
import { resolvePending, runFetch } from "@/lib/fetch/pipeline";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  try {
    // Leave room under maxDuration for the final writes.
    const resolved = await resolvePending({ limit: 10, deadlineMs: 45_000 });
    const fetched = await runFetch({ deadlineMs: 200_000 });
    return NextResponse.json({ resolved, fetched });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
