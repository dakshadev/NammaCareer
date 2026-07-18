import { getSupabase } from "@/lib/supabase";

export type SourceRunInput = {
  source: string;
  ingested: number;
  errors?: number;
  note?: string | null;
};

export async function recordSourceRun(input: SourceRunInput) {
  const supabase = getSupabase();
  const { error } = await supabase.from("source_runs").insert({
    source: input.source,
    ingested: input.ingested,
    errors: input.errors ?? 0,
    note: input.note ?? null,
  });
  // Table may not exist until migration is applied — don't fail ingestion
  if (error) {
    console.warn("recordSourceRun skipped:", error.message);
  }
}

export type SourceRunRow = {
  id: string;
  source: string;
  ran_at: string;
  ingested: number;
  errors: number;
  note: string | null;
};

export async function latestSourceRun(
  source: string
): Promise<SourceRunRow | null> {
  const supabase = getSupabase();
  const { data, error } = await supabase
    .from("source_runs")
    .select("*")
    .eq("source", source)
    .order("ran_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  return (data as SourceRunRow | null) ?? null;
}
