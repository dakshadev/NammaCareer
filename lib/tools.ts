import { fetchGdoc } from "@/lib/gdocs";
import { getSupabase } from "@/lib/supabase";

const FETCH_TIMEOUT_MS = 10_000;
const MAX_TEXT = 8000;

export type ToolName = "fetch_url" | "get_profile" | "get_form_answers";

export const TOOL_DEFINITIONS = [
  {
    name: "fetch_url" as const,
    description:
      "Fetch readable text from a URL (JD pages, company sites, public Google Docs).",
    parameters: {
      type: "object",
      properties: {
        url: { type: "string", description: "The URL to fetch" },
      },
      required: ["url"],
    },
  },
  {
    name: "get_profile" as const,
    description:
      "Get the candidate's parsed resume profile and job search preferences.",
    parameters: { type: "object", properties: {} },
  },
  {
    name: "get_form_answers" as const,
    description:
      "Get the latest drafted application form answers for this job.",
    parameters: { type: "object", properties: {} },
  },
];

function stripHtml(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function truncate(text: string, max = MAX_TEXT): string {
  if (text.length <= max) return text;
  return text.slice(0, max) + "...[truncated]";
}

/** Shared page fetch for chat tools and the Job Hunter. Caps at 8k chars. */
export async function fetchUrlText(url: string): Promise<string> {
  const trimmed = url.trim();
  if (!trimmed) return "FETCH_FAILED: missing url";

  if (trimmed.includes("docs.google.com")) {
    const text = await fetchGdoc(trimmed);
    if (!text) {
      return "FETCH_FAILED: could not fetch Google Doc (private or invalid URL)";
    }
    return truncate(text);
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(trimmed, {
      redirect: "follow",
      signal: controller.signal,
      headers: {
        "User-Agent":
          "Mozilla/5.0 (compatible; NammaCareer/1.0; +https://nammacareer.vercel.app)",
      },
    });
    if (!res.ok) return `FETCH_FAILED: HTTP ${res.status}`;
    const ct = res.headers.get("content-type") ?? "";
    const body = await res.text();
    const text = ct.includes("html") ? stripHtml(body) : body;
    return truncate(text.trim() || "FETCH_FAILED: empty response");
  } finally {
    clearTimeout(timer);
  }
}

export async function executeTool(
  name: string,
  args: Record<string, unknown>,
  jobId: string
): Promise<string> {
  try {
    switch (name) {
      case "fetch_url": {
        try {
          return await fetchUrlText(String(args.url ?? ""));
        } catch (e) {
          return `FETCH_FAILED: ${String(e)}`;
        }
      }
      case "get_profile": {
        const supabase = getSupabase();
        const { data, error } = await supabase
          .from("profile")
          .select("resume_parsed, preferences")
          .eq("id", 1)
          .maybeSingle();
        if (error) return `FETCH_FAILED: ${error.message}`;
        return JSON.stringify(data ?? { resume_parsed: null, preferences: null });
      }
      case "get_form_answers": {
        const supabase = getSupabase();
        const { data, error } = await supabase
          .from("form_answers")
          .select("*")
          .eq("job_id", jobId)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle();
        if (error) return `FETCH_FAILED: ${error.message}`;
        return data ? JSON.stringify(data) : "none yet";
      }
      default:
        return `FETCH_FAILED: unknown tool ${name}`;
    }
  } catch (e) {
    return `FETCH_FAILED: ${String(e)}`;
  }
}
