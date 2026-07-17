import { KanbanBoard } from "@/components/KanbanBoard";
import { StatsStrip, type PipelineStats } from "@/components/StatsStrip";
import { getSupabase } from "@/lib/supabase";
import type { Job } from "@/lib/types";
import type { Metadata } from "next";

export const metadata: Metadata = { title: "Pipeline" };

const PIPELINE_STATUSES = [
  "approved",
  "applied",
  "interview",
  "offer",
  "closed",
] as const;

async function loadPipelineData() {
  const supabase = getSupabase();

  const { data: jobs, error } = await supabase
    .from("jobs")
    .select("*")
    .in("status", [...PIPELINE_STATUSES])
    .order("created_at", { ascending: false });

  if (error) throw error;

  const weekAgo = new Date();
  weekAgo.setDate(weekAgo.getDate() - 7);

  const stats: PipelineStats = {
    approved: 0,
    applied: 0,
    interview: 0,
    appliedThisWeek: 0,
  };

  for (const job of jobs ?? []) {
    if (job.status === "approved") stats.approved++;
    if (job.status === "applied") stats.applied++;
    if (job.status === "interview") stats.interview++;
    if (
      job.applied_at &&
      Date.parse(job.applied_at) > weekAgo.getTime()
    ) {
      stats.appliedThisWeek++;
    }
  }

  return { jobs: (jobs ?? []) as Job[], stats };
}

export default async function PipelinePage() {
  const { jobs, stats } = await loadPipelineData();

  return (
    <div className="px-4 py-8 sm:px-10 sm:py-12">
      <h1 className="font-display text-2xl text-ink sm:text-3xl">Pipeline</h1>
      <p className="mt-2 text-ink-muted">
        Track approved jobs through applied, interview, and offer stages.
      </p>

      <div className="mt-8">
        <StatsStrip stats={stats} />
      </div>

      {jobs.length === 0 ? (
        <p className="mt-8 rounded-lg border border-dashed border-ink/20 bg-white/40 px-6 py-10 text-center text-ink-muted">
          No jobs in the pipeline yet — approve opportunities from Review.
        </p>
      ) : (
        <KanbanBoard initialJobs={jobs} />
      )}
    </div>
  );
}
