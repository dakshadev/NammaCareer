import { createHash } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { fetchGdoc } from "@/lib/gdocs";
import { recordSourceRun } from "@/lib/source-runs";
import { getSupabase } from "@/lib/supabase";
import { drainJobById } from "@/lib/worker";

export const maxDuration = 60;

async function fetchUrlText(url: string): Promise<{ text: string; source_url: string }> {
  const gdoc = await fetchGdoc(url);
  if (gdoc) return { text: gdoc, source_url: url };

  const r = await fetch(url, {
    redirect: "follow",
    headers: { "User-Agent": "NammaCareer/1.0" },
  });
  if (!r.ok) {
    throw new Error(`Failed to fetch URL (${r.status}): ${url}`);
  }
  const html = await r.text();
  const text = html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!text) throw new Error("URL returned empty text");
  return { text, source_url: url };
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const type = body.type as "email" | "jd" | "url";
    const content = (body.content as string | undefined)?.trim();

    if (!type || !["email", "jd", "url"].includes(type)) {
      return NextResponse.json(
        { error: "type must be email, jd, or url" },
        { status: 400 }
      );
    }
    if (!content) {
      return NextResponse.json({ error: "content is required" }, { status: 400 });
    }

    let raw_content = content;
    let source_url: string | null = null;
    let source_url_hash: string | null = null;

    if (type === "url") {
      const fetched = await fetchUrlText(content);
      raw_content = fetched.text;
      source_url = fetched.source_url;
      source_url_hash = createHash("md5").update(source_url).digest("hex");
    }

    const supabase = getSupabase();
    const { data: job, error } = await supabase
      .from("jobs")
      .insert({
        source: "manual",
        source_url,
        source_url_hash,
        raw_content,
        status: "pending",
      })
      .select("id, status")
      .single();

    if (error) throw error;

    const drain = await drainJobById(job.id, 3);

    await recordSourceRun({
      source: "manual",
      ingested: 1,
      errors: drain.results.some((r) => !r.idle && r.status === "error") ? 1 : 0,
      note: `manual ${type}`,
    });

    const { data: updated } = await supabase
      .from("jobs")
      .select("id, status, company, role, match_score, error_message")
      .eq("id", job.id)
      .single();

    return NextResponse.json({
      job_id: job.id,
      status: updated?.status ?? job.status,
      company: updated?.company ?? null,
      role: updated?.role ?? null,
      match_score: updated?.match_score ?? null,
      error_message: updated?.error_message ?? null,
      drain,
    });
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 500 });
  }
}
