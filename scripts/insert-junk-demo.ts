/**
 * Demo: insert a junk posting that would be rejected by ingestion guards.
 *   npx tsx scripts/insert-junk-demo.ts
 */
import { createClient } from "@supabase/supabase-js";
import { JUNK_REASON, junkReason } from "../lib/junk";
import { loadEnvFromArgs } from "./seed-lib";

loadEnvFromArgs();

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY!;
  if (!url || !key) {
    console.error("Missing Supabase env");
    process.exit(1);
  }

  const apply_url = "https://example.com/jobs/fabricated";
  const reason = junkReason({
    apply_url,
    source_url: apply_url,
    company: "Fake Co",
    role: "Intern",
  });

  console.log("junkReason() →", reason);

  const sb = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data, error } = await sb
    .from("jobs")
    .insert({
      source: "hunter_web",
      source_url: apply_url,
      apply_url,
      raw_content: "attempted junk posting (guard demo)",
      status: "error",
      error_message: reason ?? JUNK_REASON,
      company: "Fake Co",
      role: "Intern",
      notes: "JUNK_GUARD_TEST",
    })
    .select("id, status, error_message, apply_url")
    .single();

  if (error) {
    console.error(error);
    process.exit(1);
  }

  console.log("Inserted junk error row:", data);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
