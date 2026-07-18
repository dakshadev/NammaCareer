import { NextRequest, NextResponse } from "next/server";
import {
  createHuntRun,
  huntCompany,
  huntPreferences,
  isTavilyConfigured,
  markWatchlistChecked,
} from "@/lib/hunter";
import { getTavilyQuotaStatus } from "@/lib/quota";
import { recordSourceRun } from "@/lib/source-runs";
import { getSupabase } from "@/lib/supabase";
import { runDrainDeferred } from "@/lib/worker";

export const maxDuration = 60;

const DEFAULT_ROLES = ["AI intern", "ML intern"];
const DEFAULT_LOCATIONS = ["Bengaluru", "Remote"];

async function defaultPrefs(): Promise<{ role: string; location: string }> {
  const supabase = getSupabase();
  const { data: profile } = await supabase
    .from("profile")
    .select("preferences")
    .eq("id", 1)
    .maybeSingle();

  const prefs = (profile?.preferences ?? {}) as {
    roles?: string[];
    locations?: string[];
  };
  const roles = prefs.roles?.length ? prefs.roles : DEFAULT_ROLES;
  const locations = prefs.locations?.length ? prefs.locations : DEFAULT_LOCATIONS;
  return { role: roles[0], location: locations[0] };
}

export async function GET(req: NextRequest) {
  const runId = req.nextUrl.searchParams.get("run_id");

  if (runId) {
    try {
      const supabase = getSupabase();
      const { data, error } = await supabase
        .from("hunt_runs")
        .select("*")
        .eq("id", runId)
        .maybeSingle();
      if (error) throw new Error(error.message);
      if (!data) return NextResponse.json({ error: "not found" }, { status: 404 });
      return NextResponse.json({ run: data });
    } catch (e) {
      return NextResponse.json({ error: String(e) }, { status: 500 });
    }
  }

  try {
    const supabase = getSupabase();
    const configured = isTavilyConfigured();
    const quota = configured
      ? await getTavilyQuotaStatus()
      : { daily_used: 0, daily_limit: 30 as const, allowed: false as boolean };

    const { data: runs } = await supabase
      .from("hunt_runs")
      .select("*")
      .order("started_at", { ascending: false })
      .limit(5);

    const { data: companies } = await supabase
      .from("watchlist_companies_active")
      .select("id, company, last_checked_at, active")
      .eq("active", true)
      .order("company", { ascending: true });

    return NextResponse.json({
      configured,
      ...quota,
      weekly_used: quota.daily_used,
      weekly_limit: quota.daily_limit,
      manual_allowed: quota.allowed,
      runs: runs ?? [],
      companies: companies ?? [],
    });
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 500 });
  }
}

type HuntBody = {
  phase?: string;
  mode?: string;
  kind?: string;
  company?: string;
  watchlist_id?: string;
  role?: string;
  location?: string;
  run_id?: string;
};

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as HuntBody;
    const mode =
      body.mode === "company" || body.kind === "company"
        ? "company"
        : body.mode === "preferences" || body.kind === "preferences"
          ? "preferences"
          : null;

    if (!mode) {
      return NextResponse.json(
        { error: "mode must be 'company' or 'preferences'" },
        { status: 400 }
      );
    }

    // Phase 1: create run row so the UI can poll the live log immediately
    if (body.phase === "start") {
      let target: string;
      if (mode === "company") {
        const company =
          typeof body.company === "string" ? body.company.trim() : "";
        if (!company) {
          return NextResponse.json({ error: "company required" }, { status: 400 });
        }
        target = company;
      } else {
        const defaults = await defaultPrefs();
        const role =
          typeof body.role === "string" && body.role.trim()
            ? body.role.trim()
            : defaults.role;
        const location =
          typeof body.location === "string" && body.location.trim()
            ? body.location.trim()
            : defaults.location;
        target = `${role} · ${location}`;
      }
      const run_id = await createHuntRun(target, mode);
      return NextResponse.json({ run_id, target, mode });
    }

    if (mode === "preferences" && !isTavilyConfigured()) {
      return NextResponse.json(
        { error: "TAVILY_API_KEY not configured" },
        { status: 503 }
      );
    }

    let result;
    if (mode === "company") {
      const company =
        typeof body.company === "string" ? body.company.trim() : "";
      const watchlistId =
        typeof body.watchlist_id === "string" ? body.watchlist_id : null;
      if (!company) {
        return NextResponse.json({ error: "company required" }, { status: 400 });
      }
      result = await huntCompany(
        company,
        "manual",
        typeof body.run_id === "string" ? body.run_id : undefined
      );
      if (watchlistId) await markWatchlistChecked(watchlistId);
      await recordSourceRun({
        source: result.strategy === "ats" ? "hunter_ats" : "hunter_web",
        ingested: result.jobs_inserted,
        errors: 0,
        note: `manual company: ${company} · ${result.strategy} · ${result.status}`,
      });
    } else {
      const defaults = await defaultPrefs();
      const role =
        typeof body.role === "string" && body.role.trim()
          ? body.role.trim()
          : defaults.role;
      const location =
        typeof body.location === "string" && body.location.trim()
          ? body.location.trim()
          : defaults.location;
      result = await huntPreferences(
        role,
        location,
        "manual",
        typeof body.run_id === "string" ? body.run_id : undefined
      );
      await recordSourceRun({
        source: "hunter_search",
        ingested: result.jobs_inserted,
        errors: 0,
        note: `manual prefs: ${role} ${location} · ${result.status}`,
      });
    }

    if (result.status === "failed" && result.jobs_inserted === 0) {
      const quota = await getTavilyQuotaStatus().catch(() => null);
      if (quota && !quota.allowed) {
        return NextResponse.json(
          {
            skipped: true,
            reason: "daily Tavily quota exceeded",
            daily_used: quota.daily_used,
            daily_limit: quota.daily_limit,
            next_allowed_at: quota.next_allowed_at,
            ...result,
          },
          { status: 429 }
        );
      }
    }

    const drain_mode = await runDrainDeferred(12);

    return NextResponse.json({
      skipped: false,
      ...result,
      found: result.jobs_found,
      processing: true,
      drain_mode,
      message: `Found ${result.jobs_found} → screening…`,
    });
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 500 });
  }
}
