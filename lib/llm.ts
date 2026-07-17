import OpenAI from "openai";
import { z } from "zod";

const MODEL = process.env.LLM_MODEL!;

function getClient() {
  const baseURL = process.env.LLM_BASE_URL;
  const apiKey = process.env.LLM_API_KEY;

  if (!baseURL || !apiKey || !MODEL) {
    throw new Error("Missing LLM_BASE_URL, LLM_API_KEY, or LLM_MODEL");
  }

  return new OpenAI({ baseURL, apiKey });
}

const strip = (s: string) => s.replace(/```json|```/g, "").trim();

export async function zodComplete<T>(opts: {
  system: string;
  user: string;
  schema: z.ZodType<T>;
  temperature?: number;
}): Promise<T> {
  const llm = getClient();

  const ask = async (extra = "") => {
    const res = await llm.chat.completions.create({
      model: MODEL,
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
