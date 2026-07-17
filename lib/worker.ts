import { fetchGdoc } from "@/lib/gdocs";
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

      for (const link of classification.doc_links) {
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
      throw new Error("Profile resume_parsed is missing — paste resume on Sources first");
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

/** Advance exactly one job: pending→parsed or parsed→in_review. */
export async function processOneJob(): Promise<ProcessResult> {
  const supabase = getSupabase();

  const { data: pending, error: pendingError } = await supabase
    .from("jobs")
    .select("*")
    .eq("status", "pending")
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();

  if (pendingError) throw pendingError;
  if (pending) return processPending(pending as Job);

  const { data: parsed, error: parsedError } = await supabase
    .from("jobs")
    .select("*")
    .eq("status", "parsed")
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();

  if (parsedError) throw parsedError;
  if (parsed) return processParsed(parsed as Job);

  return { idle: true };
}
