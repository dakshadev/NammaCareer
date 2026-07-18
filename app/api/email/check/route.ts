import { NextRequest, NextResponse } from "next/server";
import { runEmailCheck } from "@/lib/emailCheck";

export const maxDuration = 60;
export const dynamic = "force-dynamic";

export async function POST(_req: NextRequest) {
  try {
    const result = await runEmailCheck({ drainMax: 5 });
    return NextResponse.json(result);
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 500 });
  }
}
