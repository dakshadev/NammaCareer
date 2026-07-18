import { unstable_noStore as noStore } from "next/cache";
import { KanbanBoard } from "@/components/KanbanBoard";
import { PageShell } from "@/components/PageShell";
import { StatsStrip, type PipelineStats } from "@/components/StatsStrip";
import { TodayStrip } from "@/components/TodayStrip";
import { UpNextRail } from "@/components/UpNextRail";
import { getSupabase } from "@/lib/supabase";
import { loadTodayData } from "@/lib/today";
import type { Job } from "@/lib/types";
import type { Metadata } from "next";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const metadata: Metadata = { title: "Pipeline" };

const PIPELINE_STATUSES = [
  "approved",
  "applied",
  "interview",
  "offer",
  "closed",
] as const;

async function loadPipelineData() {
  noStore();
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
  const [{ jobs, stats }, today] = await Promise.all([
    loadPipelineData(),
    loadTodayData().catch(() => ({
      nextInterview: null,
      deadlinesSoon: 0,
      toReview: 0,
      lastHunt: null,
    })),
  ]);

  return (
    <PageShell
      dense
      className="flex h-full min-h-0 flex-col overflow-hidden"
    >
      <div className="shrink-0">
        <TodayStrip data={today} />
      </div>

      <div className="shrink-0">
        <h1 className="font-display text-xl text-ink sm:text-2xl">Pipeline</h1>
        <p className="mt-1 text-sm text-ink-muted">
          Track approved jobs through applied, interview, and offer stages.
        </p>

        <div className="mt-4">
          <StatsStrip stats={stats} />
        </div>
      </div>

      {jobs.length === 0 ? (
        <div className="mt-6 px-1 py-8">
          <p className="font-mono text-sm uppercase tracking-wider text-ink">
            No jobs in pipeline
          </p>
          <p className="mt-1.5 text-sm text-ink-muted">
            Approve opportunities from Review to land them here.
          </p>
        </div>
      ) : (
        <div className="mt-4 flex min-h-0 flex-1 gap-3 overflow-hidden">
          <div className="min-h-0 min-w-0 flex-1 overflow-auto">
            <KanbanBoard initialJobs={jobs} />
          </div>
          <UpNextRail jobs={jobs} />
        </div>
      )}
    </PageShell>
  );
}
