import OpenAI from "openai";
import { z } from "zod";

function getClient() {
  const baseURL = process.env.LLM_BASE_URL;
  const apiKey = process.env.LLM_API_KEY;
  const model = process.env.LLM_MODEL;

  if (!baseURL || !apiKey || !model) {
    throw new Error("Missing LLM_BASE_URL, LLM_API_KEY, or LLM_MODEL");
  }

  return { client: new OpenAI({ baseURL, apiKey }), model };
}

const strip = (s: string) => s.replace(/```json|```/g, "").trim();

/** Phase 0 probe: vision/image_url FAIL (HTTP 503). Set LLM_VISION_SUPPORTED=true when retested. */
export function isVisionSupported(): boolean {
  return process.env.LLM_VISION_SUPPORTED === "true";
}

/** Phase 0 probe: tools/tool_calls FAIL (HTTP 502). Set true after successful retest. */
export function isNativeToolsSupported(): boolean {
  return process.env.LLM_NATIVE_TOOLS_SUPPORTED === "true";
}

export async function chatComplete(opts: {
  messages: OpenAI.Chat.ChatCompletionMessageParam[];
  temperature?: number;
  jsonMode?: boolean;
}): Promise<string> {
  const { client, model } = getClient();
  const res = await client.chat.completions.create({
    model,
    temperature: opts.temperature ?? 0.4,
    stream: false,
    ...(opts.jsonMode ? { response_format: { type: "json_object" } } : {}),
    messages: opts.messages,
  });
  return res.choices[0]?.message?.content ?? "";
}

export async function zodComplete<T>(opts: {
  system: string;
  user: string;
  schema: z.ZodType<T>;
  temperature?: number;
}): Promise<T> {
  const { client, model } = getClient();

  const ask = async (extra = "") => {
    const res = await client.chat.completions.create({
      model,
      temperature: opts.temperature ?? 0.2,
      stream: false,
      response_format: { type: "json_object" },
      messages: [
        {
          role: "system",
          content:
            opts.system +
            "\nRespond ONLY with valid JSON matching the required shape. No markdown, no prose.",
        },
        { role: "user", content: opts.user + extra },
      ],
    });
    return res.choices[0]?.message?.content ?? "";
  };

  let text = await ask();
  try {
    return opts.schema.parse(JSON.parse(strip(text)));
  } catch (e) {
    text = await ask(
      `\n\nYour previous output failed validation: ${String(e).slice(0, 500)}. Return corrected JSON only.`
    );
    return opts.schema.parse(JSON.parse(strip(text)));
  }
}

export async function zodCompleteWithImage<T>(opts: {
  system: string;
  userText: string;
  imageDataUrl: string;
  schema: z.ZodType<T>;
  temperature?: number;
}): Promise<T> {
  const { client, model } = getClient();

  const ask = async (extra = "") => {
    const res = await client.chat.completions.create({
      model,
      temperature: opts.temperature ?? 0.2,
      stream: false,
      response_format: { type: "json_object" },
      messages: [
        {
          role: "system",
          content:
            opts.system +
            "\nRespond ONLY with valid JSON matching the required shape. No markdown, no prose.",
        },
        {
          role: "user",
          content: [
            { type: "text", text: opts.userText + extra },
            { type: "image_url", image_url: { url: opts.imageDataUrl } },
          ],
        },
      ],
    });
    return res.choices[0]?.message?.content ?? "";
  };

  let text = await ask();
  try {
    return opts.schema.parse(JSON.parse(strip(text)));
  } catch (e) {
    text = await ask(
      `\n\nYour previous output failed validation: ${String(e).slice(0, 500)}. Return corrected JSON only.`
    );
    return opts.schema.parse(JSON.parse(strip(text)));
  }
}
