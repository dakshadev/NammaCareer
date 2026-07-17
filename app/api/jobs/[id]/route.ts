import { NextRequest, NextResponse } from "next/server";
import { getSupabase } from "@/lib/supabase";
import type { JobStatus } from "@/lib/types";

const ALLOWED_PATCH: JobStatus[] = [
  "pending",
  "approved",
  "declined",
  "applied",
  "interview",
  "offer",
  "closed",
];

export async function GET(
  _req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const supabase = getSupabase();
    const { data, error } = await supabase
      .from("jobs")
      .select("*")
      .eq("id", params.id)
      .maybeSingle();

    if (error) throw error;
    if (!data) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    return NextResponse.json({ job: data });
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 500 });
  }
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const body = await req.json();
    const status = body.status as JobStatus | undefined;
    const notes = body.notes as string | undefined;
    const interview_at = body.interview_at as string | null | undefined;

    if (status && !ALLOWED_PATCH.includes(status)) {
      return NextResponse.json(
        { error: `status must be one of: ${ALLOWED_PATCH.join(", ")}` },
        { status: 400 }
      );
    }

    const updates: Record<string, unknown> = {};
    if (status) {
      updates.status = status;
      if (status === "pending") {
        updates.error_message = null;
      }
      if (status === "applied") {
        updates.applied_at = new Date().toISOString();
      }
    }
    if (notes !== undefined) updates.notes = notes;
    if (interview_at !== undefined) updates.interview_at = interview_at;

    if (Object.keys(updates).length === 0) {
      return NextResponse.json({ error: "No updates provided" }, { status: 400 });
    }

    const supabase = getSupabase();
    const { data, error } = await supabase
      .from("jobs")
      .update(updates)
      .eq("id", params.id)
      .select("*")
      .single();

    if (error) throw error;

    return NextResponse.json({ job: data });
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 500 });
  }
}
