import { NextResponse } from "next/server";
import { isGmailConfigured } from "@/lib/gmail";
import { isJSearchConfigured } from "@/lib/jsearch";
import { isNotionConfigured } from "@/lib/notion";
import { getSupabase, isSupabaseConfigured } from "@/lib/supabase";

export const dynamic = "force-dynamic";

export async function GET() {
  if (!isSupabaseConfigured()) {
    return NextResponse.json({ configured: false });
  }

  try {
    const supabase = getSupabase();
    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);

    const { count: emailToday } = await supabase
      .from("jobs")
      .select("id", { count: "exact", head: true })
      .eq("source", "email")
      .gte("created_at", startOfDay.toISOString());

    const { count: activeCompanies } = await supabase
      .from("watchlist_companies_active")
      .select("id", { count: "exact", head: true })
      .eq("active", true);

    const { data: profile } = await supabase
      .from("profile")
      .select("preferences")
      .eq("id", 1)
      .maybeSingle();

    const { data: lastEmail } = await supabase
      .from("jobs")
      .select("created_at")
      .eq("source", "email")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    return NextResponse.json({
      gmail: {
        configured: isGmailConfigured(),
        ingested_today: emailToday ?? 0,
        last_poll_at: lastEmail?.created_at ?? null,
      },
      notion: {
        configured: isNotionConfigured(),
        active_companies: activeCompanies ?? 0,
      },
      search: {
        configured: isJSearchConfigured(),
        preferences: profile?.preferences ?? {
          roles: ["AI intern", "ML intern"],
          locations: ["Bengaluru", "Remote"],
        },
      },
    });
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 500 });
  }
}
