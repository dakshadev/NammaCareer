/**
 * Acceptance runner for Job Hunter.
 * Usage: npx tsx scripts/accept-hunter.ts
 */
import { existsSync, readFileSync } from "fs";
import { resolve } from "path";
import { createClient } from "@supabase/supabase-js";
import { loadEnvFromArgs } from "./seed-lib";
import { huntCompany, huntPreferences } from "../lib/hunter";
import { drainJobs } from "../lib/worker";

loadEnvFromArgs();
if (!process.env.TAVILY_API_KEY) {
  const p = resolve(__dirname, "../.env.local");
  if (existsSync(p)) {
    for (const line of readFileSync(p, "utf8").split(/\r?\n/)) {
      const m = line.match(/^([^#=]+)=(.*)$/);
      if (!m) continue;
      process.env[m[1].trim()] = m[2].trim().replace(/^["']|["']$/g, "");
    }
  }
}

const sb = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  { auth: { persistSession: false } }
);

function printSteps(steps: { t: string; action: string; detail: string }[]) {
  for (const s of steps) {
    console.log(`  ${s.t.slice(11, 19)}  ${s.action.padEnd(12)} ${s.detail}`);
  }
}

async function main() {
  const since = new Date().toISOString();
  console.log("TAVILY:", process.env.TAVILY_API_KEY ? "set" : "MISSING");

  console.log("\n=== 1) ATS: Resend (ashby, ~9 jobs) ===");
  const r1 = await huntCompany("Resend", "manual");
  console.log(
    `strategy=${r1.strategy} status=${r1.status} found=${r1.jobs_found} inserted=${r1.jobs_inserted}`
  );
  printSteps(r1.steps);
  if (r1.jobs_inserted > 0) {
    const d = await drainJobs(8);
    console.log(`drain processed=${d.processed}`);
  }

  console.log("\n=== 2) No ATS → web: Captain Fresh ===");
  const r2 = await huntCompany("Captain Fresh", "manual");
  console.log(
    `strategy=${r2.strategy} status=${r2.status} found=${r2.jobs_found} inserted=${r2.jobs_inserted}`
  );
  printSteps(r2.steps);
  if (r2.jobs_inserted > 0) {
    const d = await drainJobs(6);
    console.log(`drain processed=${d.processed}`);
  }

  console.log("\n=== 3a) Preferences: AI intern / Bengaluru ===");
  const r3 = await huntPreferences("AI intern", "Bengaluru", "manual");
  console.log(
    `status=${r3.status} found=${r3.jobs_found} inserted=${r3.jobs_inserted}`
  );
  printSteps(r3.steps);
  if (r3.jobs_inserted > 0) {
    const d = await drainJobs(8);
    console.log(`drain processed=${d.processed}`);
  }

  console.log("\n=== 3b) Preferences: ML engineer / Remote ===");
  const r4 = await huntPreferences("ML engineer", "Remote", "manual");
  console.log(
    `status=${r4.status} found=${r4.jobs_found} inserted=${r4.jobs_inserted}`
  );
  printSteps(r4.steps);
  if (r4.jobs_inserted > 0) {
    const d = await drainJobs(8);
    console.log(`drain processed=${d.processed}`);
  }

  const { data: review } = await sb
    .from("jobs")
    .select("id, company, role, status, source, match_score")
    .eq("status", "in_review")
    .in("source", ["hunter_ats", "hunter_web", "hunter_search"])
    .gte("created_at", since)
    .order("match_score", { ascending: false })
    .limit(15);

  console.log("\n=== Review (hunter, this run) ===");
  console.log(JSON.stringify(review, null, 2));

  const { data: runs } = await sb
    .from("hunt_runs")
    .select("target, kind, status, jobs_found, jobs_inserted, steps, started_at")
    .order("started_at", { ascending: false })
    .limit(6);

  console.log("\n=== hunt_runs ===");
  for (const run of runs ?? []) {
    console.log(
      `\n[${run.kind}] ${run.target} · ${run.status} · ${run.jobs_inserted}/${run.jobs_found}`
    );
    for (const s of (run.steps as { action: string; detail: string }[]) ?? []) {
      console.log(`  ${s.action}: ${s.detail}`);
    }
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
