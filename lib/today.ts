import "server-only";

import { getSupabase } from "@/lib/supabase";
import type { TodayData, TodayHunt, TodayInterview } from "@/lib/today-types";
import type { Job } from "@/lib/types";

export type { TodayData, TodayHunt, TodayInterview } from "@/lib/today-types";

function isDeadlineSoon(deadline: string | null) {
  if (!deadline) return false;
  const d = Date.parse(deadline);
  if (Number.isNaN(d)) {
    return /within\s*[123]\s*day|in\s*[123]\s*day|tomorrow/i.test(deadline);
  }
  const days = (d - Date.now()) / (1000 * 60 * 60 * 24);
  return days >= 0 && days <= 3;
}

/** Single server-side assembly of Today strip segments from existing tables. */
export async function loadTodayData(): Promise<TodayData> {
  const supabase = getSupabase();

  const [pipelineRes, reviewRes, huntRes] = await Promise.all([
    supabase
      .from("jobs")
      .select("id, company, interview_at, deadline, status")
      .in("status", ["approved", "applied", "interview", "offer"]),
    supabase
      .from("jobs")
      .select("id", { count: "exact", head: true })
      .eq("status", "in_review"),
    supabase
      .from("hunt_runs")
      .select("target, jobs_found, started_at")
      .order("started_at", { ascending: false })
      .limit(1),
  ]);

  const pipelineJobs = (pipelineRes.data ?? []) as Pick<
    Job,
    "id" | "company" | "interview_at" | "deadline" | "status"
  >[];

  const upcoming = pipelineJobs
    .filter(
      (j) =>
        j.interview_at &&
        Date.parse(j.interview_at) >= Date.now() - 60 * 60 * 1000
    )
    .sort(
      (a, b) =>
        Date.parse(a.interview_at!) - Date.parse(b.interview_at!)
    );

  const next = upcoming[0];
  const nextInterview: TodayInterview | null = next?.interview_at
    ? {
        id: next.id,
        company: next.company,
        interview_at: next.interview_at,
      }
    : null;

  const deadlinesSoon = pipelineJobs.filter((j) =>
    isDeadlineSoon(j.deadline)
  ).length;

  const hunt = huntRes.data?.[0] as TodayHunt | undefined;

  return {
    nextInterview,
    deadlinesSoon,
    toReview: reviewRes.count ?? 0,
    lastHunt: hunt
      ? {
          target: hunt.target,
          jobs_found: hunt.jobs_found ?? 0,
          started_at: hunt.started_at,
        }
      : null,
  };
}
