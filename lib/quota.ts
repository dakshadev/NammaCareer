import { getSupabase } from "@/lib/supabase";

export type QuotaKind = "auto" | "manual";

export type QuotaGuardResult = {
  allowed: boolean;
  reason?: string;
  daily_used: number;
  daily_limit: 30;
  next_allowed_at?: string;
};

const DAILY_LIMIT = 30;
const DAILY_WINDOW_MS = 24 * 60 * 60 * 1000;

/** Soft cap so a bug can't drain monthly Tavily credits. No per-kind lockout. */
export async function canCallTavily(_kind: QuotaKind): Promise<QuotaGuardResult> {
  const supabase = getSupabase();
  const dayAgo = new Date(Date.now() - DAILY_WINDOW_MS).toISOString();

  const { count: dailyUsed, error } = await supabase
    .from("api_quota")
    .select("id", { count: "exact", head: true })
    .gte("called_at", dayAgo);

  if (error) throw new Error(error.message);

  const used = dailyUsed ?? 0;
  if (used >= DAILY_LIMIT) {
    const { data: oldest } = await supabase
      .from("api_quota")
      .select("called_at")
      .gte("called_at", dayAgo)
      .order("called_at", { ascending: true })
      .limit(1)
      .maybeSingle();

    const nextAllowed = oldest?.called_at
      ? new Date(new Date(oldest.called_at).getTime() + DAILY_WINDOW_MS).toISOString()
      : undefined;

    return {
      allowed: false,
      reason: "daily Tavily quota exceeded",
      daily_used: used,
      daily_limit: DAILY_LIMIT,
      next_allowed_at: nextAllowed,
    };
  }

  return {
    allowed: true,
    daily_used: used,
    daily_limit: DAILY_LIMIT,
  };
}

/** Reserve quota before any Tavily HTTP call. */
export async function reserveTavilyQuota(
  kind: QuotaKind,
  query: string
): Promise<string> {
  const supabase = getSupabase();
  const { data, error } = await supabase
    .from("api_quota")
    .insert({ kind, query })
    .select("id")
    .single();

  if (error) throw new Error(error.message);
  return data.id;
}

export async function getTavilyQuotaStatus(): Promise<{
  daily_used: number;
  daily_limit: 30;
  allowed: boolean;
  next_allowed_at?: string;
}> {
  const guard = await canCallTavily("manual");
  return {
    daily_used: guard.daily_used,
    daily_limit: guard.daily_limit,
    allowed: guard.allowed,
    next_allowed_at: guard.next_allowed_at,
  };
}
