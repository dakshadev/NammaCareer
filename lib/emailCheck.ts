import { emailAlreadyIngested, insertJob } from "@/lib/ingest";
import { isGmailConfigured, listRecentMessages } from "@/lib/gmail";
import { recordSourceRun } from "@/lib/source-runs";
import { drainJobs } from "@/lib/worker";

export type EmailCheckResult = {
  skipped: boolean;
  reason?: string;
  scanned: number;
  new_emails: number;
  placement_related: number;
  queued: number;
  polled_at: string;
};

/**
 * Shared Gmail poll + short drain — used by cron/email and POST /api/email/check.
 */
export async function runEmailCheck(opts?: {
  drainMax?: number;
}): Promise<EmailCheckResult> {
  const drainMax = opts?.drainMax ?? 5;

  if (!isGmailConfigured()) {
    return {
      skipped: true,
      reason: "Gmail not configured",
      scanned: 0,
      new_emails: 0,
      placement_related: 0,
      queued: 0,
      polled_at: new Date().toISOString(),
    };
  }

  const messages = await listRecentMessages();
  let new_emails = 0;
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
      new_emails++;
      subjects.push(msg.subject);
    }
  }

  const drain = await drainJobs(drainMax);

  const placement_related = drain.results.filter(
    (r) => !r.idle && (r.status === "in_review" || r.status === "parsed")
  ).length;
  const queued = drain.results.filter(
    (r) => !r.idle && r.status === "in_review"
  ).length;
  const closed = drain.results.filter(
    (r) => !r.idle && r.status === "closed"
  ).length;

  await recordSourceRun({
    source: "email",
    ingested: new_emails,
    errors: drain.results.filter((r) => !r.idle && r.status === "error").length,
    note:
      subjects.length > 0
        ? subjects
            .slice(0, 3)
            .map((s) => s.slice(0, 80))
            .join(" · ")
        : `scanned ${messages.length}`,
  });

  return {
    skipped: false,
    scanned: messages.length,
    new_emails,
    placement_related:
      placement_related || Math.max(0, new_emails - closed),
    queued: queued || (new_emails > 0 ? new_emails : 0),
    polled_at: new Date().toISOString(),
  };
}
