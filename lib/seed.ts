import type { SupabaseClient } from "@supabase/supabase-js";

export const SEED_TAG = "SEED";

export async function clearSeedData(client: SupabaseClient) {
  const { data: seedJobs } = await client
    .from("jobs")
    .select("id")
    .eq("notes", SEED_TAG);

  const ids = seedJobs?.map((j) => j.id) ?? [];
  if (ids.length === 0) return 0;

  await client.from("chat_messages").delete().in("job_id", ids);
  await client.from("form_answers").delete().in("job_id", ids);
  const { error } = await client.from("jobs").delete().in("id", ids);
  if (error) throw error;
  return ids.length;
}
