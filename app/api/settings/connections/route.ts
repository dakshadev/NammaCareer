import { NextResponse } from "next/server";
import { isGmailConfigured } from "@/lib/gmail";
import { isTavilyConfigured } from "@/lib/hunter";
import { isNotionConfigured } from "@/lib/notion";

export const dynamic = "force-dynamic";

/** Read-only connection indicators (mirrors /api/health presence, no write probes). */
export async function GET() {
  const gmail = isGmailConfigured();
  const notion = isNotionConfigured();
  const tavily = isTavilyConfigured();
  const llm = Boolean(
    process.env.LLM_BASE_URL?.trim() &&
      process.env.LLM_API_KEY?.trim() &&
      process.env.LLM_MODEL?.trim()
  );

  return NextResponse.json({
    gmail: { status: gmail ? "ok" : "missing", label: gmail ? "Connected" : "Not configured" },
    notion: {
      status: notion ? "ok" : "missing",
      label: notion ? "Connected" : "Not configured",
    },
    tavily: {
      status: tavily ? "ok" : "missing",
      label: tavily ? "Ready" : "Not configured",
    },
    llm: { status: llm ? "ok" : "missing", label: llm ? "Ready" : "Not configured" },
  });
}
