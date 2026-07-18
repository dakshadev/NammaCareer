import { createHash } from "crypto";
import { getSupabase } from "@/lib/supabase";

export function hashUrl(url: string) {
  return createHash("md5").update(url).digest("hex");
}

export type InsertJobRow = {
  source:
    | "email"
    | "notion_watchlist"
    | "search"
    | "manual"
    | "hunter_ats"
    | "hunter_web"
    | "hunter_search";
  source_ref?: string | null;
  source_url?: string | null;
  source_url_hash?: string | null;
  raw_content: string;
  status?: string;
  error_message?: string | null;
  notes?: string | null;
  /** When set with status='parsed', worker skips PARSE and goes straight to EVALUATE_FIT. */
  company?: string | null;
  role?: string | null;
  location?: string | null;
  jd_summary?: string | null;
  apply_url?: string | null;
  apply_method?: string | null;
  job_type?: string | null;
};

/** Insert job; returns false if dedupe constraint hit. */
export async function insertJob(row: InsertJobRow): Promise<boolean> {
  const supabase = getSupabase();
  const { error } = await supabase.from("jobs").insert({
    ...row,
    status: row.status ?? "pending",
  });

  if (error) {
    if (error.code === "23505") return false;
    throw error;
  }
  return true;
}

export async function emailAlreadyIngested(messageId: string): Promise<boolean> {
  const supabase = getSupabase();
  const { data } = await supabase
    .from("jobs")
    .select("id")
    .eq("source", "email")
    .eq("source_ref", messageId)
    .maybeSingle();
  return Boolean(data);
}
