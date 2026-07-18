import { NextRequest, NextResponse } from "next/server";
import { assertCronAuth } from "@/lib/cron-auth";
import { runEmailCheck } from "@/lib/emailCheck";

export const maxDuration = 60;

async function handle(req: NextRequest) {
  const unauthorized = assertCronAuth(req);
  if (unauthorized) return unauthorized;

  try {
    const result = await runEmailCheck({ drainMax: 8 });
    if (result.skipped) {
      return NextResponse.json({
        skipped: true,
        reason: result.reason,
        ingested: 0,
      });
    }
    return NextResponse.json({
      skipped: false,
      scanned: result.scanned,
      ingested: result.new_emails,
      new_emails: result.new_emails,
      placement_related: result.placement_related,
      queued: result.queued,
      polled_at: result.polled_at,
    });
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 500 });
  }
}

export async function GET(req: NextRequest) {
  return handle(req);
}

export async function POST(req: NextRequest) {
  return handle(req);
}
