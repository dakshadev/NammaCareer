import { getSupabase } from "@/lib/supabase";

export type QuotaKind = "auto" | "manual";

export type QuotaGuardResult = {
  allowed: boolean;
  reason?: string;
  weekly_used: number;
  weekly_limit: 14;
  next_allowed_at?: string;
};

const WEEKLY_LIMIT = 14;
const KIND_COOLDOWN_MS = 20 * 60 * 60 * 1000;
const WEEKLY_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

export async function canCallJSearch(kind: QuotaKind): Promise<QuotaGuardResult> {
  const supabase = getSupabase();
  const now = Date.now();
  const twentyHoursAgo = new Date(now - KIND_COOLDOWN_MS).toISOString();
  const sevenDaysAgo = new Date(now - WEEKLY_WINDOW_MS).toISOString();

  const { count: weeklyUsed, error: weeklyError } = await supabase
    .from("api_quota")
    .select("id", { count: "exact", head: true })
    .gte("called_at", sevenDaysAgo);

  if (weeklyError) throw new Error(weeklyError.message);

  const used = weeklyUsed ?? 0;
  if (used >= WEEKLY_LIMIT) {
    const { data: oldest } = await supabase
      .from("api_quota")
      .select("called_at")
      .gte("called_at", sevenDaysAgo)
      .order("called_at", { ascending: true })
      .limit(1)
      .maybeSingle();

    const nextAllowed = oldest?.called_at
      ? new Date(new Date(oldest.called_at).getTime() + WEEKLY_WINDOW_MS).toISOString()
      : undefined;

    return {
      allowed: false,
      reason: "weekly quota exceeded",
      weekly_used: used,
      weekly_limit: WEEKLY_LIMIT,
      next_allowed_at: nextAllowed,
    };
  }

  const { data: recentKind, error: kindError } = await supabase
    .from("api_quota")
    .select("called_at")
    .eq("kind", kind)
    .gte("called_at", twentyHoursAgo)
    .order("called_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (kindError) throw new Error(kindError.message);

  if (recentKind?.called_at) {
    const nextAllowed = new Date(
      new Date(recentKind.called_at).getTime() + KIND_COOLDOWN_MS
    ).toISOString();
    return {
      allowed: false,
      reason: `${kind} quota used`,
      weekly_used: used,
      weekly_limit: WEEKLY_LIMIT,
      next_allowed_at: nextAllowed,
    };
  }

  return {
    allowed: true,
    weekly_used: used,
    weekly_limit: WEEKLY_LIMIT,
  };
}

/** Reserve quota before any JSearch HTTP call. */
export async function reserveJSearchQuota(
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

export async function getJSearchQuotaStatus(): Promise<{
  weekly_used: number;
  weekly_limit: 14;
  manual_allowed: boolean;
  manual_next_allowed_at?: string;
  auto_next_allowed_at?: string;
}> {
  const [manual, auto] = await Promise.all([
    canCallJSearch("manual"),
    canCallJSearch("auto"),
  ]);

  return {
    weekly_used: manual.weekly_used,
    weekly_limit: manual.weekly_limit,
    manual_allowed: manual.allowed,
    manual_next_allowed_at: manual.next_allowed_at,
    auto_next_allowed_at: auto.next_allowed_at,
  };
}
