import { Suspense } from "react";
import { notFound } from "next/navigation";
import { JobTabs } from "@/components/JobTabs";
import { isVisionSupported } from "@/lib/llm";
import { getSupabase } from "@/lib/supabase";
import type { FormAnswersRow, Job } from "@/lib/types";
import type { Metadata } from "next";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: { id: string };
}): Promise<Metadata> {
  const supabase = getSupabase();
  const { data } = await supabase
    .from("jobs")
    .select("company, role")
    .eq("id", params.id)
    .maybeSingle();
  if (!data) return { title: "Job" };
  return {
    title: `${data.company ?? "Job"} — ${data.role ?? "Detail"}`,
  };
}

export default async function JobDetailPage({
  params,
}: {
  params: { id: string };
}) {
  const supabase = getSupabase();

  const { data: job, error } = await supabase
    .from("jobs")
    .select("*")
    .eq("id", params.id)
    .maybeSingle();

  if (error) throw error;
  if (!job) notFound();

  const { data: formAnswers, error: faError } = await supabase
    .from("form_answers")
    .select("*")
    .eq("job_id", params.id)
    .order("created_at", { ascending: false });

  if (faError) throw faError;

  return (
    <div className="px-4 py-6 sm:px-8 sm:py-8">
      <div className="mx-auto w-full max-w-[1400px]">
        <Suspense fallback={<p className="font-mono text-sm text-ink-muted">Loading…</p>}>
          <JobTabs
            job={job as Job}
            formAnswers={(formAnswers ?? []) as FormAnswersRow[]}
            visionSupported={isVisionSupported()}
          />
        </Suspense>
      </div>
    </div>
  );
}
