import { NextResponse } from "next/server";
import { getSupabase } from "@/lib/supabase";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const supabase = getSupabase();
    const { data, error } = await supabase
      .from("jobs")
      .select("*")
      .in("status", ["in_review", "error"])
      .order("created_at", { ascending: false });

    if (error) throw error;

    return NextResponse.json({ jobs: data ?? [] });
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 500 });
  }
}
