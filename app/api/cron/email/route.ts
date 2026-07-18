import { NextRequest, NextResponse } from "next/server";
import { assertCronAuth } from "@/lib/cron-auth";
import { emailAlreadyIngested, insertJob } from "@/lib/ingest";
import { isGmailConfigured, listRecentMessages } from "@/lib/gmail";
import { recordSourceRun } from "@/lib/source-runs";
import { drainJobs } from "@/lib/worker";

export const maxDuration = 60;

async function handle(req: NextRequest) {
  const unauthorized = assertCronAuth(req);
  if (unauthorized) return unauthorized;

  if (!isGmailConfigured()) {
    return NextResponse.json({ skipped: true, reason: "Gmail not configured", ingested: 0 });
  }

  try {
    const messages = await listRecentMessages();
    let ingested = 0;
    const subjects: string[] = [];

    for (const msg of messages) {
      if (await emailAlreadyIngested(msg.id)) continue;
      const raw = `Subject: ${msg.subject}\n\n${msg.body}`;
      const inserted = await insertJob({
        source: "email",
        source_ref: msg.id,
        raw_content: raw,
      });
      if (inserted) {
        ingested++;
        subjects.push(msg.subject);
      }
    }

    const drain = await drainJobs(8);

    await recordSourceRun({
      source: "email",
      ingested,
      errors: drain.results.filter((r) => !r.idle && r.status === "error").length,
      note:
        subjects.length > 0
          ? subjects
              .slice(0, 3)
              .map((s) => s.slice(0, 80))
              .join(" · ")
          : `scanned ${messages.length}`,
    });

    return NextResponse.json({
      skipped: false,
      scanned: messages.length,
      ingested,
      drain,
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
