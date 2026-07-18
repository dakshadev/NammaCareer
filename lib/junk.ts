/** Domains that must never land in Review as real postings. */
const JUNK_HOST_EXACT = new Set([
  "example.com",
  "www.example.com",
  "test.com",
  "www.test.com",
  "localhost",
  "127.0.0.1",
  "0.0.0.0",
]);

export const JUNK_REASON = "junk/incomplete posting";

export function hostOfUrl(url: string | null | undefined): string {
  if (!url?.trim()) return "";
  try {
    return new URL(url.trim()).hostname.toLowerCase();
  } catch {
    return "";
  }
}

/** True if hostname is example/test/localhost/invalid TLD junk. */
export function isJunkHost(host: string): boolean {
  if (!host) return false;
  if (JUNK_HOST_EXACT.has(host)) return true;
  if (host.endsWith(".example.com") || host.endsWith(".test.com")) return true;
  if (host.endsWith(".invalid") || host === "invalid") return true;
  if (host.endsWith(".localhost")) return true;
  return false;
}

export function isJunkUrl(url: string | null | undefined): boolean {
  const host = hostOfUrl(url);
  return Boolean(host) && isJunkHost(host);
}

/**
 * Reject fabricated / incomplete postings before they reach in_review.
 * Returns a reason string when junk; null when OK.
 */
export function junkReason(opts: {
  apply_url?: string | null;
  source_url?: string | null;
  company?: string | null;
  role?: string | null;
}): string | null {
  if (isJunkUrl(opts.apply_url) || isJunkUrl(opts.source_url)) {
    return JUNK_REASON;
  }
  const company = (opts.company ?? "").trim();
  const role = (opts.role ?? "").trim();
  if (!company || !role) return JUNK_REASON;
  return null;
}
