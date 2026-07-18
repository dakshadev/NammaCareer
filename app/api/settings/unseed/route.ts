import { NextResponse } from "next/server";
import { clearSeedData } from "@/lib/seed";
import { getSupabase, isSupabaseConfigured } from "@/lib/supabase";

export const dynamic = "force-dynamic";

export async function POST() {
  if (!isSupabaseConfigured()) {
    return NextResponse.json({ error: "Supabase not configured" }, { status: 503 });
  }
  try {
    const supabase = getSupabase();
    const removed = await clearSeedData(supabase);
    return NextResponse.json({ ok: true, removed });
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 500 });
  }
}
