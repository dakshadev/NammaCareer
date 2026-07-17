import { canCallJSearch, reserveJSearchQuota, type QuotaGuardResult, type QuotaKind } from "@/lib/quota";

export function isJSearchConfigured(): boolean {
  return Boolean(process.env.JSEARCH_API_KEY);
}

export type JSearchHit = {
  job_id?: string;
  job_title?: string;
  employer_name?: string;
  job_apply_link?: string;
  job_description?: string;
  job_city?: string;
  job_country?: string;
  [key: string]: unknown;
};

export type JSearchResult =
  | { ok: true; hits: JSearchHit[]; quota_id: string }
  | ({ ok: false; skipped: true } & QuotaGuardResult);

async function callJSearchApi(query: string): Promise<JSearchHit[]> {
  const key = process.env.JSEARCH_API_KEY;
  if (!key) throw new Error("JSEARCH_API_KEY not configured");

  const url = new URL("https://jsearch.p.rapidapi.com/search");
  url.searchParams.set("query", query);
  url.searchParams.set("num_pages", "1");

  const res = await fetch(url.toString(), {
    headers: {
      "X-RapidAPI-Key": key,
      "X-RapidAPI-Host": "jsearch.p.rapidapi.com",
    },
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`JSearch ${res.status}: ${text.slice(0, 300)}`);
  }

  const data = await res.json();
  return (data.data ?? []) as JSearchHit[];
}

/** Reserve quota, then perform exactly one JSearch HTTP request. */
export async function searchJobs(query: string, kind: QuotaKind): Promise<JSearchResult> {
  const guard = await canCallJSearch(kind);
  if (!guard.allowed) {
    return { ok: false, skipped: true, ...guard };
  }

  const quota_id = await reserveJSearchQuota(kind, query);
  const hits = await callJSearchApi(query);
  return { ok: true, hits, quota_id };
}
