import { fetchGdoc } from "@/lib/gdocs";
import { junkReason } from "@/lib/junk";
import { zodComplete } from "@/lib/llm";
import {
  CLASSIFY_EMAIL,
  EVALUATE_FIT,
  PARSE_JOB,
} from "@/lib/prompts";
import {
  EmailClassification,
  Evaluation,
  ParsedJob,
  type ResumeParsedType,
} from "@/lib/schemas";
import { getSupabase } from "@/lib/supabase";
import type { Job } from "@/lib/types";

export type ProcessResult =
  | { idle: true }
  | { idle: false; job_id: string; status: string; step: string };

export type DrainResult = {
  processed: number;
  results: ProcessResult[];
  idle: boolean;
};

async function markError(jobId: string, error: unknown) {
  const supabase = getSupabase();
  await supabase
    .from("jobs")
    .update({
      status: "error",
      error_message: String(error).slice(0, 2000),
    })
    .eq("id", jobId);
}

/** CAS claim: only proceeds if a row was affected. */
async function claimJob(
  fromStatus: string,
  claimStatus: string
): Promise<Job | null> {
  const supabase = getSupabase();

  const { data: candidates, error: selectError } = await supabase
    .from("jobs")
    .select("*")
    .eq("status", fromStatus)
    .order("created_at", { ascending: true })
    .limit(5);

  if (selectError) throw selectError;
  if (!candidates?.length) return null;

  for (const candidate of candidates) {
    // Skip soft-claimed rows (fallback lock)
    if ((candidate.error_message ?? "").startsWith("__claiming__")) continue;

    // Prefer status-based claim (requires migration for *_claiming statuses)
    const { data: claimed, error: claimError } = await supabase
      .from("jobs")
      .update({ status: claimStatus })
      .eq("id", candidate.id)
      .eq("status", fromStatus)
      .select("*")
      .maybeSingle();

    if (!claimError && claimed) return claimed as Job;

    // Fallback if check constraint rejects claiming statuses (migration not applied yet)
    const constraintBlocked =
      claimError &&
      (claimError.code === "23514" ||
        /check constraint|invalid input|violates/i.test(claimError.message ?? ""));

    if (!constraintBlocked) {
      // Raced or other error — try next candidate
      if (claimError && claimError.code !== "PGRST116") {
        console.warn("claim status update:", claimError.message);
      }
      continue;
    }

    const { data: locked, error: lockError } = await supabase
      .from("jobs")
      .update({ error_message: `__claiming__:${claimStatus}` })
      .eq("id", candidate.id)
      .eq("status", fromStatus)
      .or("error_message.is.null,error_message.not.like.__claiming__*")
      .select("*")
      .maybeSingle();

    if (lockError) {
      console.warn("claim lock fallback:", lockError.message);
      continue;
    }
    if (locked) return locked as Job;
  }

  return null;
}

async function processPending(job: Job): Promise<ProcessResult> {
  const supabase = getSupabase();
  let raw = job.raw_content ?? "";

  try {
    if (job.source === "email") {
      const classification = await zodComplete({
        system: CLASSIFY_EMAIL,
        user: raw,
        schema: EmailClassification,
      });

      if (!classification.is_placement_related) {
        await supabase
          .from("jobs")
          .update({
            status: "closed",
            error_message: null,
            notes: "Closed: not placement-related",
          })
          .eq("id", job.id);
        return { idle: false, job_id: job.id, status: "closed", step: "classify" };
      }

      for (const link of classification.doc_links ?? []) {
        const text = await fetchGdoc(link);
        if (text) {
          raw += `\n\n--- Google Doc (${link}) ---\n${text}`;
        } else {
          raw += `\n\n--- Google Doc (${link}) ---\n[JD document is private or unreachable — paste manually]`;
        }
      }
    }

    const parsed = await zodComplete({
      system: PARSE_JOB,
      user: raw,
      schema: ParsedJob,
    });

    const junk = junkReason({
      apply_url: (parsed.apply_url as string | null) ?? null,
      source_url: job.source_url,
      company: (parsed.company as string | null) ?? null,
      role: (parsed.role as string | null) ?? null,
    });

    if (junk) {
      await supabase
        .from("jobs")
        .update({
          raw_content: raw,
          company: parsed.company,
          role: parsed.role,
          location: parsed.location,
          job_type: parsed.job_type,
          stipend_salary: parsed.stipend_salary,
          deadline: parsed.deadline,
          eligibility_raw: parsed.eligibility_raw,
          jd_summary: parsed.jd_summary,
          apply_url: parsed.apply_url,
          apply_method: parsed.apply_method,
          status: "error",
          error_message: junk,
        })
        .eq("id", job.id);
      return { idle: false, job_id: job.id, status: "error", step: "parse" };
    }

    await supabase
      .from("jobs")
      .update({
        raw_content: raw,
        company: parsed.company,
        role: parsed.role,
        location: parsed.location,
        job_type: parsed.job_type,
        stipend_salary: parsed.stipend_salary,
        deadline: parsed.deadline,
        eligibility_raw: parsed.eligibility_raw,
        jd_summary: parsed.jd_summary,
        apply_url: parsed.apply_url,
        apply_method: parsed.apply_method,
        status: "parsed",
        error_message: null,
      })
      .eq("id", job.id);

    return { idle: false, job_id: job.id, status: "parsed", step: "parse" };
  } catch (e) {
    await markError(job.id, e);
    return { idle: false, job_id: job.id, status: "error", step: "parse" };
  }
}

async function processParsed(job: Job): Promise<ProcessResult> {
  const supabase = getSupabase();

  try {
    const { data: profile, error: profileError } = await supabase
      .from("profile")
      .select("resume_parsed, preferences")
      .eq("id", 1)
      .maybeSingle();

    if (profileError) throw profileError;
    if (!profile?.resume_parsed) {
      throw new Error("Profile resume_parsed is missing — paste resume in Settings first");
    }

    const junk = junkReason({
      apply_url: job.apply_url,
      source_url: job.source_url,
      company: job.company,
      role: job.role,
    });
    if (junk) {
      await markError(job.id, junk);
      return { idle: false, job_id: job.id, status: "error", step: "evaluate" };
    }

    const resume = profile.resume_parsed as ResumeParsedType;
    const name = resume.name || "the candidate";

    const jobJson = {
      company: job.company,
      role: job.role,
      location: job.location,
      job_type: job.job_type,
      stipend_salary: job.stipend_salary,
      deadline: job.deadline,
      eligibility_raw: job.eligibility_raw,
      jd_summary: job.jd_summary,
      apply_url: job.apply_url,
      apply_method: job.apply_method,
    };

    const evaluation = await zodComplete({
      system: EVALUATE_FIT(name),
      user: JSON.stringify({
        profile: resume,
        preferences: profile.preferences ?? {},
        job: jobJson,
      }),
      schema: Evaluation,
    });

    await supabase
      .from("jobs")
      .update({
        match_score: evaluation.match_score,
        fit_reasons: evaluation.fit_reasons,
        eligibility_check: evaluation.eligibility_check,
        eligibility_notes: evaluation.eligibility_notes,
        flags: evaluation.flags,
        status: "in_review",
        error_message: null,
      })
      .eq("id", job.id);

    return { idle: false, job_id: job.id, status: "in_review", step: "evaluate" };
  } catch (e) {
    await markError(job.id, e);
    return { idle: false, job_id: job.id, status: "error", step: "evaluate" };
  }
}

/**
 * Advance exactly one stage on one job.
 * Claims via compare-and-swap so cron + inline drains never double-process.
 */
export async function processOne(): Promise<ProcessResult> {
  const pendingClaim = await claimJob("pending", "parsed_claiming");
  if (pendingClaim) return processPending(pendingClaim);

  const parsedClaim = await claimJob("parsed", "evaluated_claiming");
  if (parsedClaim) return processParsed(parsedClaim);

  return { idle: true };
}

/** Claim and advance a specific job (for manual ingest with a backlog). */
async function claimSpecific(
  jobId: string,
  fromStatus: string,
  claimStatus: string
): Promise<Job | null> {
  const supabase = getSupabase();

  const { data: claimed, error: claimError } = await supabase
    .from("jobs")
    .update({ status: claimStatus })
    .eq("id", jobId)
    .eq("status", fromStatus)
    .select("*")
    .maybeSingle();

  if (!claimError && claimed) return claimed as Job;

  const constraintBlocked =
    claimError &&
    (claimError.code === "23514" ||
      /check constraint|invalid input|violates/i.test(claimError.message ?? ""));

  if (!constraintBlocked) return null;

  const { data: locked, error: lockError } = await supabase
    .from("jobs")
    .update({ error_message: `__claiming__:${claimStatus}` })
    .eq("id", jobId)
    .eq("status", fromStatus)
    .or("error_message.is.null,error_message.not.like.__claiming__*")
    .select("*")
    .maybeSingle();

  if (lockError) throw lockError;
  return (locked as Job | null) ?? null;
}

/** Process one job id through parse + evaluate (up to maxSteps). */
export async function drainJobById(
  jobId: string,
  maxSteps = 3
): Promise<DrainResult> {
  const results: ProcessResult[] = [];
  const supabase = getSupabase();

  for (let i = 0; i < maxSteps; i++) {
    const { data: job, error } = await supabase
      .from("jobs")
      .select("*")
      .eq("id", jobId)
      .maybeSingle();
    if (error) throw error;
    if (!job) break;

    const status = job.status as string;
    if (
      status === "in_review" ||
      status === "error" ||
      status === "closed" ||
      status === "approved" ||
      status === "declined"
    ) {
      break;
    }

    if (status === "pending") {
      const claimed = await claimSpecific(jobId, "pending", "parsed_claiming");
      if (!claimed) break;
      results.push(await processPending(claimed));
      continue;
    }

    if (status === "parsed") {
      const claimed = await claimSpecific(jobId, "parsed", "evaluated_claiming");
      if (!claimed) break;
      results.push(await processParsed(claimed));
      continue;
    }

    // Mid-claim or unexpected — stop
    break;
  }

  return { processed: results.length, results, idle: results.length === 0 };
}

/** @deprecated Use processOne */
export async function processOneJob(): Promise<ProcessResult> {
  return processOne();
}

/** Loop processOne until idle, maxItems, or deadline. */
export async function drainJobs(
  maxItems = 12,
  deadlineMs = 50000
): Promise<DrainResult> {
  const deadline = Date.now() + deadlineMs;
  const results: ProcessResult[] = [];

  for (let i = 0; i < maxItems; i++) {
    if (Date.now() >= deadline) break;
    const result = await processOne();
    if (result.idle) {
      return { processed: results.length, results, idle: true };
    }
    results.push(result);
  }

  return { processed: results.length, results, idle: false };
}

/** Fire-and-forget drain when waitUntil is available; otherwise await. */
export async function runDrainDeferred(
  maxItems: number,
  deadlineMs = 50000
): Promise<"deferred" | "awaited"> {
  const work = drainJobs(maxItems, deadlineMs).catch((e) => {
    console.error("drainJobs failed", e);
  });

  try {
    const mod = await import("@vercel/functions");
    if (typeof mod.waitUntil === "function") {
      mod.waitUntil(work);
      return "deferred";
    }
  } catch {
    /* not on Vercel or package missing */
  }

  await work;
  return "awaited";
}
