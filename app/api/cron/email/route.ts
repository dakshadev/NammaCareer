import { NextRequest, NextResponse } from "next/server";
import { assertCronAuth } from "@/lib/cron-auth";
import { emailAlreadyIngested, insertJob } from "@/lib/ingest";
import { isGmailConfigured, listRecentMessages } from "@/lib/gmail";

async function handle(req: NextRequest) {
  const unauthorized = assertCronAuth(req);
  if (unauthorized) return unauthorized;

  if (!isGmailConfigured()) {
    return NextResponse.json({ skipped: true, reason: "Gmail not configured", ingested: 0 });
  }

  try {
    const messages = await listRecentMessages();
    let ingested = 0;

    for (const msg of messages) {
      if (await emailAlreadyIngested(msg.id)) continue;
      const inserted = await insertJob({
        source: "email",
        source_ref: msg.id,
        raw_content: msg.body,
      });
      if (inserted) ingested++;
    }

    return NextResponse.json({
      skipped: false,
      scanned: messages.length,
      ingested,
      polled_at: new Date().toISOString(),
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
