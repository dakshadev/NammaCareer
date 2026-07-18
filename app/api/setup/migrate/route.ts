import { NextRequest, NextResponse } from "next/server";
import { assertCronAuth } from "@/lib/cron-auth";
import { getSupabase } from "@/lib/supabase";

export const dynamic = "force-dynamic";

/**
 * Probe whether hunt_runs migration is applied.
 * Auth: Bearer CRON_SECRET
 */
export async function GET(req: NextRequest) {
  const unauthorized = assertCronAuth(req);
  if (unauthorized) return unauthorized;

  const supabase = getSupabase();
  const { error } = await supabase.from("hunt_runs").select("id").limit(1);
  const applied = !error;

  return NextResponse.json({
    applied,
    hint: applied
      ? "hunt_runs migration OK"
      : "Run supabase/APPLY_NOW.sql (or migrations/20260718130000_hunt_runs.sql) in the Supabase SQL editor",
  });
}
