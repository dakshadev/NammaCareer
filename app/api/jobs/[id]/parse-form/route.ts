import { NextRequest, NextResponse } from "next/server";
import { isVisionSupported, zodComplete, zodCompleteWithImage } from "@/lib/llm";
import { PARSE_FORM, REGENERATE_ANSWER } from "@/lib/prompts";
import {
  FormAnswerPatch,
  FormQuestions,
  ParseFormBody,
  RegenerateAnswer,
} from "@/lib/schemas";
import { getSupabase } from "@/lib/supabase";

type FormError = {
  error: string;
  hint: string;
};

async function loadContext(jobId: string) {
  const supabase = getSupabase();

  const { data: job, error: jobError } = await supabase
    .from("jobs")
    .select("*")
    .eq("id", jobId)
    .maybeSingle();
  if (jobError) throw jobError;
  if (!job) return null;

  const { data: profile, error: profileError } = await supabase
    .from("profile")
    .select("resume_parsed")
    .eq("id", 1)
    .maybeSingle();
  if (profileError) throw profileError;

  return { job, profile, supabase };
}

function buildUserPrompt(
  formData: string,
  job: {
    company: string | null;
    role: string | null;
    jd_summary: string | null;
  },
  resumeParsed: unknown
) {
  return `FORM DATA:
${formData}

JOB CONTEXT:
${JSON.stringify({
  company: job.company,
  role: job.role,
  jd_summary: job.jd_summary,
})}

CANDIDATE PROFILE:
${JSON.stringify(resumeParsed ?? {})}

Return JSON: { "questions": [{ "question": "...", "type": "text|paragraph|mcq|checkbox|file|date|email", "answer": "..." }] }`;
}

async function extractGoogleFormBlob(url: string): Promise<string> {
  const res = await fetch(url, {
    redirect: "follow",
    headers: {
      "User-Agent":
        "Mozilla/5.0 (compatible; NammaCareer/1.0; +https://nammacareer.local)",
    },
  });

  const finalUrl = res.url;
  const html = await res.text();

  if (
    finalUrl.includes("accounts.google.com") ||
    html.includes("accounts.google.com")
  ) {
    const err: FormError = {
      error: "form_not_public",
      hint: "Screenshot the form and upload it instead",
    };
    throw err;
  }

  const marker = "var FB_PUBLIC_LOAD_DATA_ = ";
  const idx = html.indexOf(marker);
  if (idx === -1) {
    throw new Error("Could not extract Google Form data from page");
  }

  const start = idx + marker.length;
  const endMarker = ";</script>";
  const end = html.indexOf(endMarker, start);
  if (end === -1) {
    throw new Error("Could not find end of Google Form data");
  }

  const jsonStr = html.slice(start, end);
  const parsed = JSON.parse(jsonStr);
  return JSON.stringify(parsed).slice(0, 30000);
}

function isGoogleFormUrl(url: string) {
  try {
    const host = new URL(url).hostname;
    return (
      host === "docs.google.com" ||
      host.endsWith(".docs.google.com") ||
      host === "forms.gle"
    );
  } catch {
    return false;
  }
}

function isUnsupportedFormHost(url: string) {
  try {
    const host = new URL(url).hostname;
    return host === "forms.office.com" || host.endsWith(".forms.office.com");
  } catch {
    return false;
  }
}

export async function POST(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const raw = await req.json();
    let body: ReturnType<typeof ParseFormBody.parse>;
    try {
      body = ParseFormBody.parse(raw);
    } catch (e) {
      return NextResponse.json({ error: String(e) }, { status: 400 });
    }

    const ctx = await loadContext(params.id);
    if (!ctx) {
      return NextResponse.json({ error: "Job not found" }, { status: 404 });
    }

    const { job, profile, supabase } = ctx;

    if (body.kind === "regenerate") {
      const result = await zodComplete({
        system: REGENERATE_ANSWER,
        user: `QUESTION: ${body.question}

CURRENT ANSWER:
${body.currentAnswer}

JOB CONTEXT:
${JSON.stringify({
  company: job.company,
  role: job.role,
  jd_summary: job.jd_summary,
})}

CANDIDATE PROFILE:
${JSON.stringify(profile?.resume_parsed ?? {})}`,
        schema: RegenerateAnswer,
      });
      return NextResponse.json({ answer: result.answer });
    }

    let formData = "";
    let formUrl: string | null = null;

    if (body.kind === "url") {
      formUrl = body.url;
      if (isUnsupportedFormHost(body.url)) {
        return NextResponse.json(
          {
            error: "unsupported_form_host",
            hint: "Screenshot the form and upload it instead — works for any portal",
          },
          { status: 422 }
        );
      }
      if (!isGoogleFormUrl(body.url)) {
        return NextResponse.json(
          {
            error: "unsupported_form_host",
            hint: "Screenshot the form and upload it instead — works for any portal",
          },
          { status: 422 }
        );
      }
      try {
        formData = await extractGoogleFormBlob(body.url);
      } catch (e) {
        if (
          e &&
          typeof e === "object" &&
          "error" in e &&
          (e as FormError).error === "form_not_public"
        ) {
          return NextResponse.json(e, { status: 422 });
        }
        throw e;
      }
    } else if (body.kind === "image") {
      if (!isVisionSupported()) {
        return NextResponse.json(
          {
            error: "vision_unavailable",
            hint: "Paste the form questions as text below",
          },
          { status: 422 }
        );
      }
      const parsed = await zodCompleteWithImage({
        system: PARSE_FORM,
        userText: buildUserPrompt(
          "See the attached form screenshot.",
          job,
          profile?.resume_parsed
        ),
        imageDataUrl: body.dataUrl,
        schema: FormQuestions,
      });

      const { data: inserted, error: insertError } = await supabase
        .from("form_answers")
        .insert({
          job_id: params.id,
          form_url: null,
          questions: parsed.questions,
        })
        .select("*")
        .single();

      if (insertError) throw insertError;
      return NextResponse.json({ form_answers: inserted });
    } else {
      formData = body.content.slice(0, 30000);
    }

    const parsed = await zodComplete({
      system: PARSE_FORM,
      user: buildUserPrompt(formData, job, profile?.resume_parsed),
      schema: FormQuestions,
    });

    const { data: inserted, error: insertError } = await supabase
      .from("form_answers")
      .insert({
        job_id: params.id,
        form_url: formUrl,
        questions: parsed.questions,
      })
      .select("*")
      .single();

    if (insertError) throw insertError;

    return NextResponse.json({ form_answers: inserted });
  } catch (e) {
    if (e && typeof e === "object" && "error" in e) {
      return NextResponse.json(e, { status: 422 });
    }
    return NextResponse.json({ error: String(e) }, { status: 500 });
  }
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const raw = await req.json();
    let body: ReturnType<typeof FormAnswerPatch.parse>;
    try {
      body = FormAnswerPatch.parse(raw);
    } catch (e) {
      return NextResponse.json({ error: String(e) }, { status: 400 });
    }

    const supabase = getSupabase();
    const { data: row, error: fetchError } = await supabase
      .from("form_answers")
      .select("*")
      .eq("id", body.formAnswersId)
      .eq("job_id", params.id)
      .maybeSingle();

    if (fetchError) throw fetchError;
    if (!row) {
      return NextResponse.json({ error: "Form answers not found" }, { status: 404 });
    }

    const questions = Array.isArray(row.questions) ? [...row.questions] : [];
    if (body.questionIndex >= questions.length) {
      return NextResponse.json({ error: "Invalid question index" }, { status: 400 });
    }

    questions[body.questionIndex] = {
      ...questions[body.questionIndex],
      answer: body.answer,
    };

    const { data: updated, error: updateError } = await supabase
      .from("form_answers")
      .update({ questions })
      .eq("id", body.formAnswersId)
      .select("*")
      .single();

    if (updateError) throw updateError;

    return NextResponse.json({ form_answers: updated });
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 500 });
  }
}
