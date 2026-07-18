/**
 * @deprecated JSearch is unplugged. Job discovery now uses lib/hunter.ts (ATS + Tavily).
 * Kept only so old imports fail loudly at call sites during migration; do not use.
 */
export function isJSearchConfigured(): boolean {
  return false;
}

export type JSearchHit = Record<string, unknown>;

export async function searchJobs(
  _query: string,
  _kind: "auto" | "manual"
): Promise<never> {
  throw new Error("JSearch removed — use huntCompany / huntPreferences from lib/hunter.ts");
}
