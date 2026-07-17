import { NextResponse } from "next/server";
import { zodComplete } from "@/lib/llm";
import { LlmPing } from "@/lib/schemas";

export async function GET() {
  try {
    const result = await zodComplete({
      system: "Return a JSON object with ok: true and ping: a short greeting.",
      user: 'Reply with {"ok":true,"ping":"pong from NammaCareer"}',
      schema: LlmPing,
      temperature: 0,
    });
    return NextResponse.json({ success: true, data: result });
  } catch (e) {
    return NextResponse.json(
      { success: false, error: String(e) },
      { status: 500 }
    );
  }
}

export async function POST() {
  return GET();
}
