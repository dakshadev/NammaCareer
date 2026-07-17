/**
 * Remove all seed-tagged demo data.
 *
 * Local:
 *   npx tsx scripts/unseed.ts
 *
 * Production:
 *   npx tsx scripts/unseed.ts --env-file .env.production.local
 *   npx tsx scripts/unseed.ts --prod
 */
import { createClient } from "@supabase/supabase-js";
import { clearSeedData, loadEnvFromArgs, SEED_TAG } from "./seed-lib";

loadEnvFromArgs();

const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY!;
if (!url || !key) {
  console.error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY");
  process.exit(1);
}

const supabase = createClient(url, key, {
  auth: { persistSession: false, autoRefreshToken: false },
});

async function main() {
  const removed = await clearSeedData(supabase);
  console.log(`Removed ${removed} seed job(s) and related chat/form rows.`);

  const { count } = await supabase
    .from("jobs")
    .select("*", { count: "exact", head: true })
    .eq("notes", SEED_TAG);

  console.log(`Remaining seed-tagged jobs: ${count ?? 0}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
