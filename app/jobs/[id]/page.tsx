import { notFound } from "next/navigation";
import { JobTabs } from "@/components/JobTabs";
import { isVisionSupported } from "@/lib/llm";
import { getSupabase } from "@/lib/supabase";
import type { FormAnswersRow, Job } from "@/lib/types";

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
    <div className="px-10 py-12">
      <JobTabs
        job={job as Job}
        formAnswers={(formAnswers ?? []) as FormAnswersRow[]}
        visionSupported={isVisionSupported()}
      />
    </div>
  );
}
