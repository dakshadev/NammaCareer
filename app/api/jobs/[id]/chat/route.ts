import { NextRequest, NextResponse } from "next/server";
import OpenAI from "openai";
import { z } from "zod";
import { chatComplete, isNativeToolsSupported } from "@/lib/llm";
import { CHAT_SYSTEM } from "@/lib/prompts";
import { ChatAction } from "@/lib/schemas";
import { getSupabase } from "@/lib/supabase";
import { executeTool, TOOL_DEFINITIONS } from "@/lib/tools";
import type { Job } from "@/lib/types";

export const maxDuration = 60;

const MAX_ITERATIONS = 4;
const TOOL_RESULT_MAX = 4000;
const strip = (s: string) => s.replace(/```json|```/g, "").trim();

type DbMessage = {
  id: string;
  role: string;
  content: string;
  tool_name: string | null;
  created_at: string;
};

export type DisplayMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  created_at: string;
  tools_used?: string[];
};

function truncateToolResult(text: string): string {
  if (text.length <= TOOL_RESULT_MAX) return text;
  return text.slice(0, TOOL_RESULT_MAX) + "...[truncated]";
}

function compactJob(job: Job) {
  return {
    company: job.company,
    role: job.role,
    jd_summary: job.jd_summary,
    eligibility_notes: job.eligibility_notes,
    fit_reasons: job.fit_reasons,
    flags: job.flags,
    deadline: job.deadline,
    status: job.status,
    interview_at: job.interview_at,
    apply_method: job.apply_method,
    source_url: job.source_url,
  };
}

function toDisplayMessages(rows: DbMessage[]): DisplayMessage[] {
  const out: DisplayMessage[] = [];
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (row.role === "tool") continue;
    if (row.role !== "user" && row.role !== "assistant") continue;

    const msg: DisplayMessage = {
      id: row.id,
      role: row.role,
      content: row.content,
      created_at: row.created_at,
    };

    if (row.role === "assistant") {
      const tools: string[] = [];
      let j = i - 1;
      while (j >= 0 && rows[j].role === "tool") {
        const tn = rows[j].tool_name;
        if (tn) tools.unshift(tn);
        j--;
      }
      if (tools.length > 0) msg.tools_used = Array.from(new Set(tools));
    }

    out.push(msg);
  }
  return out;
}

async function parseChatAction(raw: string): Promise<z.infer<typeof ChatAction>> {
  try {
    return ChatAction.parse(JSON.parse(strip(raw)));
  } catch {
    const retry = await chatComplete({
      messages: [
        {
          role: "user",
          content: `Your previous output was invalid JSON. Return corrected JSON only.\n\nPrevious output:\n${raw.slice(0, 2000)}`,
        },
      ],
      jsonMode: true,
      temperature: 0.4,
    });
    try {
      return ChatAction.parse(JSON.parse(strip(retry)));
    } catch {
      return { action: "final", text: raw.trim() || "I couldn't format a response." };
    }
  }
}

type PersistRow = {
  role: "assistant" | "tool";
  content: string;
  tool_name?: string | null;
};

async function runJsonProtocolLoop(
  system: string,
  history: OpenAI.Chat.ChatCompletionMessageParam[],
  jobId: string
): Promise<{ reply: string; toolsUsed: string[]; toPersist: PersistRow[] }> {
  const messages: OpenAI.Chat.ChatCompletionMessageParam[] = [
    { role: "system", content: system },
    ...history,
  ];
  const toolsUsed: string[] = [];
  const toPersist: PersistRow[] = [];

  for (let i = 0; i < MAX_ITERATIONS; i++) {
    const forceFinal = i === MAX_ITERATIONS - 1;
    const callMessages = forceFinal
      ? [
          ...messages,
          {
            role: "user" as const,
            content:
              'Answer now with what you have. Respond with {"action":"final","text":"..."}.',
          },
        ]
      : messages;

    const raw = await chatComplete({
      messages: callMessages,
      jsonMode: true,
      temperature: 0.4,
    });

    const action = await parseChatAction(raw);

    if (action.action === "final") {
      toPersist.push({ role: "assistant", content: action.text });
      return { reply: action.text, toolsUsed, toPersist };
    }

    if (forceFinal) {
      const fallback = raw.trim() || "Here's what I can tell you from the context above.";
      toPersist.push({ role: "assistant", content: fallback });
      return { reply: fallback, toolsUsed, toPersist };
    }

    toPersist.push({ role: "assistant", content: raw });

    const result = truncateToolResult(
      await executeTool(action.tool, action.args ?? {}, jobId)
    );
    toolsUsed.push(action.tool);
    toPersist.push({
      role: "tool",
      content: result,
      tool_name: action.tool,
    });

    messages.push({ role: "assistant", content: raw });
    messages.push({
      role: "user",
      content: `Tool ${action.tool} result:\n${result}`,
    });
  }

  const fallback =
    "I hit my tool limit — here's a brief answer based on what I gathered so far.";
  toPersist.push({ role: "assistant", content: fallback });
  return { reply: fallback, toolsUsed, toPersist };
}

function getLlmClient() {
  const baseURL = process.env.LLM_BASE_URL;
  const apiKey = process.env.LLM_API_KEY;
  const model = process.env.LLM_MODEL;
  if (!baseURL || !apiKey || !model) {
    throw new Error("Missing LLM env vars");
  }
  return { llm: new OpenAI({ baseURL, apiKey }), model };
}

async function runNativeToolsLoop(
  system: string,
  history: OpenAI.Chat.ChatCompletionMessageParam[],
  jobId: string
): Promise<{ reply: string; toolsUsed: string[]; toPersist: PersistRow[] }> {
  const { llm, model } = getLlmClient();
  const messages: OpenAI.Chat.ChatCompletionMessageParam[] = [
    { role: "system", content: system },
    ...history,
  ];
  const toolsUsed: string[] = [];
  const toPersist: PersistRow[] = [];

  for (let i = 0; i < MAX_ITERATIONS; i++) {
    const forceFinal = i === MAX_ITERATIONS - 1;
    const res = await llm.chat.completions.create({
      model,
      temperature: 0.4,
      stream: false,
      messages: forceFinal
        ? [
            ...messages,
            { role: "user", content: "Answer now with what you have." },
          ]
        : messages,
      tools: forceFinal
        ? undefined
        : TOOL_DEFINITIONS.map((t) => ({
            type: "function" as const,
            function: {
              name: t.name,
              description: t.description,
              parameters: t.parameters,
            },
          })),
    });

    const choice = res.choices[0]?.message;
    if (!choice) {
      const fallback = "No response from the model.";
      toPersist.push({ role: "assistant", content: fallback });
      return { reply: fallback, toolsUsed, toPersist };
    }

    const toolCalls = choice.tool_calls;
    if (!toolCalls?.length || forceFinal) {
      const text = choice.content?.trim() || "No response from the model.";
      toPersist.push({ role: "assistant", content: text });
      return { reply: text, toolsUsed, toPersist };
    }

    messages.push(choice as OpenAI.Chat.ChatCompletionMessageParam);
    toPersist.push({
      role: "assistant",
      content: choice.content || JSON.stringify(toolCalls),
    });

    for (const call of toolCalls) {
      if (call.type !== "function") continue;
      const name = call.function.name;
      let args: Record<string, unknown> = {};
      try {
        args = JSON.parse(call.function.arguments || "{}");
      } catch {
        args = {};
      }
      const result = truncateToolResult(await executeTool(name, args, jobId));
      toolsUsed.push(name);
      toPersist.push({ role: "tool", content: result, tool_name: name });
      messages.push({
        role: "tool",
        tool_call_id: call.id,
        content: result,
      });
    }
  }

  const fallback =
    "I hit my tool limit — here's a brief answer based on what I gathered so far.";
  toPersist.push({ role: "assistant", content: fallback });
  return { reply: fallback, toolsUsed, toPersist };
}

export async function GET(
  _req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const supabase = getSupabase();
    const { data, error } = await supabase
      .from("chat_messages")
      .select("id, role, content, tool_name, created_at")
      .eq("job_id", params.id)
      .order("created_at", { ascending: true });

    if (error) throw error;

    return NextResponse.json({
      messages: toDisplayMessages((data ?? []) as DbMessage[]),
    });
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 500 });
  }
}

export async function POST(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const body = await req.json();
    const message = String(body.message ?? "").trim();
    if (!message) {
      return NextResponse.json({ error: "message is required" }, { status: 400 });
    }

    const supabase = getSupabase();

    const { data: job, error: jobError } = await supabase
      .from("jobs")
      .select("*")
      .eq("id", params.id)
      .maybeSingle();

    if (jobError) throw jobError;
    if (!job) {
      return NextResponse.json({ error: "Job not found" }, { status: 404 });
    }

    const { data: profile } = await supabase
      .from("profile")
      .select("resume_parsed, preferences")
      .eq("id", 1)
      .maybeSingle();

    const name =
      (profile?.resume_parsed as { name?: string } | null)?.name ?? "the candidate";
    const profileJson = JSON.stringify(profile ?? {});

    await supabase.from("chat_messages").insert({
      job_id: params.id,
      role: "user",
      content: message,
    });

    const { data: recent } = await supabase
      .from("chat_messages")
      .select("role, content")
      .eq("job_id", params.id)
      .order("created_at", { ascending: false })
      .limit(20);

    const chronological = [...(recent ?? [])].reverse();
    const history: OpenAI.Chat.ChatCompletionMessageParam[] = chronological
      .filter((m) => m.role === "user" || m.role === "assistant")
      .map((m) => ({
        role: m.role as "user" | "assistant",
        content: m.content,
      }));

    const useNative = isNativeToolsSupported();
    const system = CHAT_SYSTEM(
      name,
      compactJob(job as Job),
      profileJson,
      !useNative
    );

    const { reply, toolsUsed, toPersist } = useNative
      ? await runNativeToolsLoop(system, history, params.id)
      : await runJsonProtocolLoop(system, history, params.id);

    if (toPersist.length > 0) {
      await supabase.from("chat_messages").insert(
        toPersist.map((row) => ({
          job_id: params.id,
          role: row.role,
          content: row.content,
          tool_name: row.tool_name ?? null,
        }))
      );
    } else {
      await supabase.from("chat_messages").insert({
        job_id: params.id,
        role: "assistant",
        content: reply,
      });
    }

    return NextResponse.json({
      reply,
      tools_used: Array.from(new Set(toolsUsed)),
    });
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 500 });
  }
}
