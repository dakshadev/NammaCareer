"use client";

import { useCallback, useState } from "react";
import type { FormAnswersRow, FormQuestion, Job } from "@/lib/types";

const MAX_IMAGE_BYTES = 4 * 1024 * 1024;

async function downscaleImage(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const maxW = 1600;
  const scale = bitmap.width > maxW ? maxW / bitmap.width : 1;
  const w = Math.round(bitmap.width * scale);
  const h = Math.round(bitmap.height * scale);

  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas unavailable");
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();

  return canvas.toDataURL("image/jpeg", 0.85);
}

function formatCopyAll(questions: FormQuestion[]) {
  return questions
    .filter((q) => q.type !== "file")
    .map((q) => `Q: ${q.question}\nA: ${q.answer}`)
    .join("\n\n");
}

type Props = {
  job: Job;
  initialFormAnswers: FormAnswersRow | null;
  visionSupported: boolean;
};

export function ApplyHelper({
  job,
  initialFormAnswers,
  visionSupported,
}: Props) {
  const [formUrl, setFormUrl] = useState(job.apply_url ?? "");
  const [pastedText, setPastedText] = useState("");
  const [formAnswers, setFormAnswers] = useState<FormAnswersRow | null>(
    initialFormAnswers
  );
  const [loading, setLoading] = useState(false);
  const [regenerating, setRegenerating] = useState<number | null>(null);
  const [inlineMessage, setInlineMessage] = useState<{
    tone: "info" | "error";
    text: string;
  } | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  const showResults = formAnswers != null;

  const parseForm = useCallback(
    async (body: Record<string, unknown>) => {
      setLoading(true);
      setInlineMessage(null);
      try {
        const res = await fetch(`/api/jobs/${job.id}/parse-form`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });
        const data = await res.json();
        if (!res.ok) {
          if (res.status === 422 && data.hint) {
            setInlineMessage({
              tone: "info",
              text: `${data.error === "form_not_public" ? "This form requires sign-in. " : ""}${data.hint}`,
            });
            return;
          }
          throw new Error(data.error ?? data.hint ?? "Parse failed");
        }
        setFormAnswers(data.form_answers);
        setInlineMessage(null);
      } catch (e) {
        setInlineMessage({ tone: "error", text: String(e) });
      } finally {
        setLoading(false);
      }
    },
    [job.id]
  );

  async function handleUrlParse() {
    if (!formUrl.trim()) return;
    await parseForm({ kind: "url", url: formUrl.trim() });
  }

  async function handleImageUpload(file: File) {
    if (file.size > MAX_IMAGE_BYTES) {
      setInlineMessage({
        tone: "error",
        text: "Image must be under 4 MB.",
      });
      return;
    }
    const dataUrl = await downscaleImage(file);
    await parseForm({ kind: "image", dataUrl });
  }

  async function handleTextParse() {
    if (!pastedText.trim()) return;
    await parseForm({ kind: "text", content: pastedText.trim() });
  }

  async function regenerateAnswer(index: number) {
    if (!formAnswers) return;
    const q = formAnswers.questions[index];
    setRegenerating(index);
    try {
      const res = await fetch(`/api/jobs/${job.id}/parse-form`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: "regenerate",
          question: q.question,
          currentAnswer: q.answer,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Regenerate failed");

      const patchRes = await fetch(`/api/jobs/${job.id}/parse-form`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          formAnswersId: formAnswers.id,
          questionIndex: index,
          answer: data.answer,
        }),
      });
      const patchData = await patchRes.json();
      if (!patchRes.ok) throw new Error(patchData.error ?? "Save failed");
      setFormAnswers(patchData.form_answers);
    } catch (e) {
      setInlineMessage({ tone: "error", text: String(e) });
    } finally {
      setRegenerating(null);
    }
  }

  async function copyText(text: string, key: string) {
    await navigator.clipboard.writeText(text);
    setCopied(key);
    setTimeout(() => setCopied(null), 1500);
  }

  const questions = formAnswers?.questions ?? [];

  return (
    <div className="space-y-6">
      {showResults && (
        <div className="flex items-center justify-between">
          <p className="text-sm text-ink-muted">
            Parsed {questions.length} question{questions.length === 1 ? "" : "s"}
            {formAnswers?.form_url && (
              <span className="ml-2 text-xs">from {formAnswers.form_url}</span>
            )}
          </p>
          <button
            type="button"
            onClick={() => setFormAnswers(null)}
            className="text-sm text-accent hover:underline"
          >
            Re-parse
          </button>
        </div>
      )}

      {!showResults && (
        <>
          <div className="space-y-3">
            <label className="block text-sm font-medium text-ink">Form URL</label>
            <div className="flex gap-2">
              <input
                type="url"
                value={formUrl}
                onChange={(e) => setFormUrl(e.target.value)}
                placeholder="https://docs.google.com/forms/..."
                className="flex-1 rounded-control border border-border bg-surface-2 px-3 py-2 text-sm text-ink"
              />
              <button
                type="button"
                disabled={loading || !formUrl.trim()}
                onClick={handleUrlParse}
                className="btn-press rounded-control bg-accent px-4 py-2 text-sm font-medium text-bg hover:bg-accent-hover disabled:opacity-50"
              >
                {loading ? "Parsing…" : "Parse this form"}
              </button>
            </div>
          </div>

          <div className="relative py-2 text-center">
            <span className="bg-surface px-3 text-sm text-ink-muted">or</span>
            <div className="absolute inset-0 flex items-center">
              <div className="w-full border-t border-border" />
            </div>
          </div>

          <div className="space-y-3">
            <label className="block text-sm font-medium text-ink">
              Screenshot upload
            </label>
            <input
              type="file"
              accept="image/*"
              disabled={loading}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleImageUpload(file);
              }}
              className="block w-full text-sm text-ink-muted file:mr-3 file:rounded-control file:border-0 file:bg-surface-2 file:px-3 file:py-2 file:text-sm file:text-ink"
            />
            {!visionSupported && (
              <p className="text-xs text-ink-muted">
                Vision parsing unavailable on this endpoint (Phase 0 probe: FAIL).
                Use paste mode below.
              </p>
            )}
          </div>

          {!visionSupported && (
            <div className="space-y-3">
              <label className="block text-sm font-medium text-ink">
                Paste form questions
              </label>
              <textarea
                value={pastedText}
                onChange={(e) => setPastedText(e.target.value)}
                rows={6}
                placeholder="Paste the form questions and any option lists here…"
                className="w-full rounded-control border border-border bg-surface-2 px-3 py-2 text-sm text-ink"
              />
              <button
                type="button"
                disabled={loading || !pastedText.trim()}
                onClick={handleTextParse}
                className="btn-press rounded-control border border-border bg-surface px-4 py-2 text-sm font-medium text-ink hover:bg-surface-2 disabled:opacity-50"
              >
                {loading ? "Parsing…" : "Parse pasted text"}
              </button>
            </div>
          )}
        </>
      )}

      {inlineMessage && (
        <p
          className={`rounded-control border border-border bg-surface-2 px-4 py-3 text-sm ${
            inlineMessage.tone === "error"
              ? "text-bad"
              : "text-warn"
          }`}
        >
          {inlineMessage.text}
        </p>
      )}

      {showResults && questions.length > 0 && (
        <div className="space-y-4">
          <button
            type="button"
            onClick={() => copyText(formatCopyAll(questions), "all")}
            className="btn-press rounded-control border border-border bg-surface px-3 py-1.5 text-sm font-medium text-ink hover:bg-surface-2"
          >
            {copied === "all" ? "Copied ✓" : "Copy all"}
          </button>

          <ol className="space-y-5">
            {questions.map((q, i) => (
              <li
                key={`${q.question}-${i}`}
                className="rounded-card border border-border bg-surface p-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <p className="font-medium text-ink">
                    {i + 1}. {q.question}
                  </p>
                  <span className="rounded-control bg-surface-2 px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider text-ink-muted">
                    {q.type}
                  </span>
                </div>

                {q.type === "file" ? (
                  <p className="mt-3 text-sm text-ink-muted">📎 upload manually</p>
                ) : (
                  <div className="mt-3">
                    <pre className="whitespace-pre-wrap rounded-control bg-surface-2 p-3 font-mono text-sm text-ink">
                      {q.answer}
                    </pre>
                    <div className="mt-2 flex gap-2">
                      <button
                        type="button"
                        onClick={() => copyText(q.answer, `q-${i}`)}
                        className="btn-press rounded-control border border-border px-2 py-1 text-xs text-ink hover:bg-surface-2"
                      >
                        {copied === `q-${i}` ? "Copied ✓" : "Copy"}
                      </button>
                      {q.answer.length > 200 && (
                        <button
                          type="button"
                          disabled={regenerating === i}
                          onClick={() => regenerateAnswer(i)}
                          className="btn-press rounded-control border border-border px-2 py-1 text-xs text-ink hover:bg-surface-2 disabled:opacity-50"
                        >
                          {regenerating === i ? "…" : "↻ Regenerate"}
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </li>
            ))}
          </ol>
        </div>
      )}
    </div>
  );
}
