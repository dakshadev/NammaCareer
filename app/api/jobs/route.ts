import { unstable_noStore as noStore } from "next/cache";
import { NextResponse } from "next/server";
import { getSupabase } from "@/lib/supabase";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const PROCESSING = [
  "pending",
  "parsed_claiming",
  "parsed",
  "evaluated_claiming",
  "evaluated",
] as const;

export async function GET() {
  noStore();
  try {
    const supabase = getSupabase();
    const { data, error } = await supabase
      .from("jobs")
      .select("*")
      .in("status", ["in_review", "error"])
      .order("created_at", { ascending: false });

    if (error) throw error;

    const { count: processing } = await supabase
      .from("jobs")
      .select("id", { count: "exact", head: true })
      .in("status", [...PROCESSING]);

    const { count: errors } = await supabase
      .from("jobs")
      .select("id", { count: "exact", head: true })
      .eq("status", "error");

    const { count: inReviewDone } = await supabase
      .from("jobs")
      .select("id", { count: "exact", head: true })
      .eq("status", "in_review");

    return NextResponse.json(
      {
        jobs: data ?? [],
        counts: {
          processing: processing ?? 0,
          errors: errors ?? 0,
          in_review: inReviewDone ?? 0,
        },
      },
      {
        headers: {
          "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
        },
      }
    );
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 500 });
  }
}
