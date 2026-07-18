import { NextRequest, NextResponse } from "next/server";
import { zodComplete } from "@/lib/llm";
import { PARSE_RESUME } from "@/lib/prompts";
import { ResumeParsed } from "@/lib/schemas";
import { getSupabase, isSupabaseConfigured } from "@/lib/supabase";

export async function GET() {
  if (!isSupabaseConfigured()) {
    return NextResponse.json({
      configured: false,
      profile: null,
    });
  }

  try {
    const supabase = getSupabase();
    const { data, error } = await supabase
      .from("profile")
      .select("*")
      .eq("id", 1)
      .maybeSingle();

    if (error) throw error;

    return NextResponse.json({
      configured: true,
      profile: data,
    });
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  if (!isSupabaseConfigured()) {
    return NextResponse.json(
      {
        error:
          "Supabase not configured. Add NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY to .env.local",
      },
      { status: 503 }
    );
  }

  try {
    const body = await req.json();
    const resume_raw = body.resume_raw as string | undefined;
    const preferences = body.preferences as
      | {
          roles?: string[];
          locations?: string[];
          international?: boolean;
          min_score_default?: number | null;
          search_cursor?: number;
        }
      | undefined;

    if (preferences) {
      const supabase = getSupabase();
      const { data: existing } = await supabase
        .from("profile")
        .select("resume_raw, resume_parsed, preferences")
        .eq("id", 1)
        .maybeSingle();

      const prev = (existing?.preferences ?? {}) as Record<string, unknown>;
      const merged = {
        ...prev,
        ...preferences,
        roles: preferences.roles ?? prev.roles,
        locations: preferences.locations ?? prev.locations,
      };

      const { data, error } = await supabase
        .from("profile")
        .upsert({
          id: 1,
          resume_raw: existing?.resume_raw ?? null,
          resume_parsed: existing?.resume_parsed ?? null,
          preferences: merged,
          updated_at: new Date().toISOString(),
        })
        .select()
        .single();
      if (error) throw error;
      return NextResponse.json({ success: true, preferences: data.preferences });
    }

    if (!resume_raw?.trim()) {
      return NextResponse.json(
        { error: "resume_raw or preferences is required" },
        { status: 400 }
      );
    }

    const resume_parsed = await zodComplete({
      system: PARSE_RESUME,
      user: resume_raw,
      schema: ResumeParsed,
    });

    const supabase = getSupabase();
    const { data, error } = await supabase
      .from("profile")
      .upsert({
        id: 1,
        resume_raw,
        resume_parsed,
        updated_at: new Date().toISOString(),
      })
      .select()
      .single();

    if (error) throw error;

    return NextResponse.json({
      success: true,
      resume_parsed: data.resume_parsed,
    });
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 500 });
  }
}
