import { createClient } from "@supabase/supabase-js";
import { NextRequest, NextResponse } from "next/server";
import { assertCronAuth } from "@/lib/cron-auth";
import { getSupabase, isSupabaseConfigured } from "@/lib/supabase";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const REQUIRED_ENV = [
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_ANON_KEY",
  "SUPABASE_SERVICE_ROLE_KEY",
  "LLM_BASE_URL",
  "LLM_API_KEY",
  "LLM_MODEL",
  "GOOGLE_CLIENT_ID",
  "GOOGLE_CLIENT_SECRET",
  "GOOGLE_REFRESH_TOKEN",
  "TAVILY_API_KEY",
  "CRON_SECRET",
] as const;

function envPresent(): Record<(typeof REQUIRED_ENV)[number], boolean> {
  const out = {} as Record<(typeof REQUIRED_ENV)[number], boolean>;
  for (const key of REQUIRED_ENV) {
    out[key] = Boolean(process.env[key]?.trim());
  }
  return out;
}

function getAnonClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return null;
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

async function probeSupabaseRead() {
  if (!isSupabaseConfigured()) {
    return { status: "error" as const, error: "supabase not configured" };
  }
  try {
    const supabase = getSupabase();
    const { data, error } = await supabase.from("jobs").select("id").limit(1);
    if (error) return { status: "error" as const, error: error.message };
    return { status: "ok" as const, rows: data?.length ?? 0 };
  } catch (e) {
    return { status: "error" as const, error: String(e) };
  }
}

async function probeWrite(kind: "service" | "anon") {
  const client =
    kind === "service"
      ? isSupabaseConfigured()
        ? getSupabase()
        : null
      : getAnonClient();

  if (!client) {
    return {
      status: "error" as const,
      error:
        kind === "service"
          ? "service client not configured"
          : "anon client not configured",
    };
  }

  const probe = {
    source: "manual" as const,
    status: "closed" as const,
    notes: "HEALTHCHECK",
    raw_content: "healthcheck probe — safe to delete",
    company: "HEALTHCHECK",
    role: "probe",
  };

  try {
    const { data, error } = await client
      .from("jobs")
      .insert(probe)
      .select("id");

    if (error) {
      return { status: "error" as const, error: error.message };
    }

    if (!data || data.length === 0) {
      return { status: "silent-zero-rows" as const };
    }

    const id = data[0].id as string;
    const { error: delError } = await client.from("jobs").delete().eq("id", id);
    if (delError) {
      return {
        status: "error" as const,
        error: `insert ok but delete failed: ${delError.message}`,
        leftover_id: id,
      };
    }

    return { status: "ok" as const };
  } catch (e) {
    return { status: "error" as const, error: String(e) };
  }
}

async function probeRlsStatus() {
  if (!isSupabaseConfigured()) {
    return { status: "error" as const, error: "supabase not configured" };
  }

  try {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY!;
    const catalog = createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false },
      db: { schema: "pg_catalog" },
    });

    const { data, error } = await catalog
      .from("pg_class")
      .select("relname, relrowsecurity")
      .in("relname", ["jobs", "chat_messages", "form_answers"]);

    if (error) {
      // Fallback: PostgREST usually cannot expose pg_catalog — report unknown.
      return {
        status: "unavailable" as const,
        error: error.message,
        note: "pg_catalog not exposed via PostgREST; rely on supabase_write_anon",
      };
    }

    const tables: Record<string, boolean | null> = {
      jobs: null,
      chat_messages: null,
      form_answers: null,
    };
    for (const row of data ?? []) {
      tables[row.relname as string] = Boolean(row.relrowsecurity);
    }
    return { status: "ok" as const, tables };
  } catch (e) {
    return { status: "unavailable" as const, error: String(e) };
  }
}

async function probeGmail() {
  const present = {
    GOOGLE_CLIENT_ID: Boolean(process.env.GOOGLE_CLIENT_ID?.trim()),
    GOOGLE_CLIENT_SECRET: Boolean(process.env.GOOGLE_CLIENT_SECRET?.trim()),
    GOOGLE_REFRESH_TOKEN: Boolean(process.env.GOOGLE_REFRESH_TOKEN?.trim()),
  };

  if (
    !present.GOOGLE_CLIENT_ID ||
    !present.GOOGLE_CLIENT_SECRET ||
    !present.GOOGLE_REFRESH_TOKEN
  ) {
    return {
      status: "error" as const,
      error: "missing google env vars",
      missing: Object.entries(present)
        .filter(([, v]) => !v)
        .map(([k]) => k),
      present,
    };
  }

  try {
    const body = new URLSearchParams({
      client_id: process.env.GOOGLE_CLIENT_ID!,
      client_secret: process.env.GOOGLE_CLIENT_SECRET!,
      refresh_token: process.env.GOOGLE_REFRESH_TOKEN!,
      grant_type: "refresh_token",
    });
    const res = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return {
        status: "error" as const,
        error: data.error_description ?? data.error ?? `HTTP ${res.status}`,
        http_status: res.status,
        present,
      };
    }
    return {
      status: "ok" as const,
      token_type: data.token_type ?? null,
      expires_in: data.expires_in ?? null,
      present,
    };
  } catch (e) {
    return { status: "error" as const, error: String(e), present };
  }
}

async function probeTavily(doProbe: boolean) {
  const keyPresent = Boolean(process.env.TAVILY_API_KEY?.trim());
  let lastQuota: unknown[] = [];
  let quotaError: string | null = null;

  if (isSupabaseConfigured()) {
    try {
      const supabase = getSupabase();
      const { data, error } = await supabase
        .from("api_quota")
        .select("id, called_at, kind, query")
        .order("called_at", { ascending: false })
        .limit(5);
      if (error) quotaError = error.message;
      else lastQuota = data ?? [];
    } catch (e) {
      quotaError = String(e);
    }
  }

  if (!doProbe) {
    return {
      key_present: keyPresent,
      last_5_api_quota: lastQuota,
      quota_error: quotaError,
      probe: null,
      note: "pass ?probe_tavily=1 to call Tavily (spends quota)",
    };
  }

  if (!keyPresent) {
    return {
      key_present: false,
      last_5_api_quota: lastQuota,
      quota_error: quotaError,
      probe: { status: "error" as const, error: "TAVILY_API_KEY missing" },
    };
  }

  try {
    const res = await fetch("https://api.tavily.com/search", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        api_key: process.env.TAVILY_API_KEY,
        query: "AI intern Bengaluru careers",
        max_results: 1,
      }),
    });
    const text = await res.text();
    let hits = 0;
    try {
      const json = JSON.parse(text);
      hits = Array.isArray(json.results) ? json.results.length : 0;
    } catch {
      /* ignore */
    }

    return {
      key_present: true,
      last_5_api_quota: lastQuota,
      quota_error: quotaError,
      probe: {
        status: res.ok ? ("ok" as const) : ("error" as const),
        http_status: res.status,
        hits,
        body_preview: text.slice(0, 200),
      },
    };
  } catch (e) {
    return {
      key_present: true,
      last_5_api_quota: lastQuota,
      quota_error: quotaError,
      probe: { status: "error" as const, error: String(e) },
    };
  }
}

async function probeLlm() {
  const present = {
    LLM_BASE_URL: Boolean(process.env.LLM_BASE_URL?.trim()),
    LLM_API_KEY: Boolean(process.env.LLM_API_KEY?.trim()),
    LLM_MODEL: Boolean(process.env.LLM_MODEL?.trim()),
  };
  if (!present.LLM_BASE_URL || !present.LLM_API_KEY || !present.LLM_MODEL) {
    return {
      status: "error" as const,
      error: "missing LLM env vars",
      present,
    };
  }

  try {
    const res = await fetch(`${process.env.LLM_BASE_URL}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${process.env.LLM_API_KEY}`,
      },
      body: JSON.stringify({
        model: process.env.LLM_MODEL,
        max_tokens: 1,
        messages: [{ role: "user", content: "ping" }],
      }),
    });
    const text = await res.text();
    if (!res.ok) {
      return {
        status: "error" as const,
        error: `HTTP ${res.status}: ${text.slice(0, 200)}`,
        present,
      };
    }
    return { status: "ok" as const, present };
  } catch (e) {
    return { status: "error" as const, error: String(e), present };
  }
}

export async function GET(req: NextRequest) {
  const denied = assertCronAuth(req);
  if (denied) return denied;

  const probeTavilyFlag =
    req.nextUrl.searchParams.get("probe_tavily") === "1";

  const [
    supabase_read,
    supabase_write,
    supabase_write_anon,
    rls_status,
    gmail,
    tavily,
    llm,
  ] = await Promise.all([
    probeSupabaseRead(),
    probeWrite("service"),
    probeWrite("anon"),
    probeRlsStatus(),
    probeGmail(),
    probeTavily(probeTavilyFlag),
    probeLlm(),
  ]);

  return NextResponse.json({
    ok: true,
    env: envPresent(),
    supabase_read,
    supabase_write,
    supabase_write_anon,
    rls_status,
    gmail,
    tavily,
    llm,
  });
}
