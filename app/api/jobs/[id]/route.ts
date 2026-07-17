import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { JobPatch } from "@/lib/schemas";
import { getSupabase } from "@/lib/supabase";

export async function GET(
  _req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const supabase = getSupabase();
    const { data: job, error } = await supabase
      .from("jobs")
      .select("*")
      .eq("id", params.id)
      .maybeSingle();

    if (error) throw error;
    if (!job) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    const { data: formAnswers, error: faError } = await supabase
      .from("form_answers")
      .select("*")
      .eq("job_id", params.id)
      .order("created_at", { ascending: false });

    if (faError) throw faError;

    return NextResponse.json({ job, form_answers: formAnswers ?? [] });
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 500 });
  }
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const raw = await req.json();
    const unknown = Object.keys(raw).filter(
      (k) => !["status", "notes", "interview_at"].includes(k)
    );
    if (unknown.length > 0) {
      return NextResponse.json(
        { error: `Unknown fields: ${unknown.join(", ")}` },
        { status: 400 }
      );
    }

    let body: z.infer<typeof JobPatch>;
    try {
      body = JobPatch.parse(raw);
    } catch (e) {
      return NextResponse.json({ error: String(e) }, { status: 400 });
    }

    if (Object.keys(body).length === 0) {
      return NextResponse.json({ error: "No updates provided" }, { status: 400 });
    }

    const supabase = getSupabase();

    const updates: Record<string, unknown> = {};
    if (body.status !== undefined) {
      updates.status = body.status;
      if (body.status === "applied") {
        const { data: existing } = await supabase
          .from("jobs")
          .select("applied_at")
          .eq("id", params.id)
          .maybeSingle();
        if (!existing?.applied_at) {
          updates.applied_at = new Date().toISOString();
        }
      }
    }
    if (body.notes !== undefined) updates.notes = body.notes;
    if (body.interview_at !== undefined) updates.interview_at = body.interview_at;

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
