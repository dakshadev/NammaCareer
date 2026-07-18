"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { ApplyHelper } from "@/components/ApplyHelper";
import { ChatPanel } from "@/components/ChatPanel";
import { jobScoreClass } from "@/components/JobCard";
import { JobOverview } from "@/components/JobOverview";
import { ScoreMeter } from "@/components/ScoreMeter";
import { SourceBadge } from "@/components/SourceBadge";
import type { FormAnswersRow, Job, JobStatus } from "@/lib/types";

const TABS = ["Overview", "Apply Helper", "Chat"] as const;
type Tab = (typeof TABS)[number];

const STATUS_OPTIONS: JobStatus[] = [
  "approved",
  "applied",
  "interview",
  "offer",
  "closed",
  "declined",
];

function tabFromQuery(raw: string | null): Tab {
  if (raw === "chat") return "Chat";
  if (raw === "apply") return "Apply Helper";
  return "Overview";
}

function statusPillClass(status: JobStatus) {
  const map: Partial<Record<JobStatus, string>> = {
    approved: "border-accent text-accent",
    applied: "border-rule text-ink",
    interview: "border-warn text-warn",
    offer: "border-good text-good",
    closed: "border-rule text-ink-muted",
    declined: "border-bad text-bad",
  };
  return map[status] ?? "border-rule text-ink-muted";
}

function toDatetimeLocal(iso: string | null) {
  if (!iso) return "";
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

type Props = {
  job: Job;
  formAnswers: FormAnswersRow[];
  visionSupported: boolean;
};

export function JobTabs({ job: initialJob, formAnswers, visionSupported }: Props) {
  const searchParams = useSearchParams();
  const [tab, setTab] = useState<Tab>(() =>
    tabFromQuery(searchParams.get("tab"))
  );
  const [job, setJob] = useState(initialJob);
  const [notes, setNotes] = useState(initialJob.notes ?? "");
  const [notesSaved, setNotesSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setTab(tabFromQuery(searchParams.get("tab")));
  }, [searchParams]);

  const latestFormAnswers =
    formAnswers.length > 0
      ? formAnswers.sort(
          (a, b) => Date.parse(b.created_at) - Date.parse(a.created_at)
        )[0]
      : null;

  const patchJob = useCallback(
    async (updates: Record<string, unknown>) => {
      setBusy(true);
      setError(null);
      try {
        const prev = job;
        const res = await fetch(`/api/jobs/${job.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(updates),
        });
        let data: { error?: string; job?: Job } = {};
        try {
          data = await res.json();
        } catch {
          data = {};
        }
        if (!res.ok) {
          setJob(prev);
          throw new Error(
            `${res.status}: ${data.error ?? res.statusText ?? "Update failed"}`
          );
        }
        setJob(data.job as Job);
        return data.job as Job;
      } catch (e) {
        setError(String(e));
        return null;
      } finally {
        setBusy(false);
      }
    },
    [job]
  );

  const showInterviewInput = ["approved", "applied", "interview"].includes(
    job.status
  );

  const statusOptions = STATUS_OPTIONS.includes(job.status)
    ? STATUS_OPTIONS
    : [job.status, ...STATUS_OPTIONS];

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link
            href="/pipeline"
            className="text-sm text-accent underline-offset-2 hover:underline"
          >
            Back to pipeline
          </Link>
          <h1 className="mt-2 font-display text-3xl text-ink">
            {job.company ?? "Unknown"} — {job.role ?? "Role TBD"}
          </h1>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <span
              className={`border px-2 py-1 font-mono text-[10px] font-medium uppercase tracking-wider ${statusPillClass(job.status)}`}
            >
              {job.status.replace("_", " ")}
            </span>
            <ScoreMeter score={job.match_score} size="md" />
            <span
              className={`font-mono text-sm font-medium tabular-nums ${jobScoreClass(job.match_score)}`}
            >
              {job.match_score != null ? `Match ${job.match_score}` : "No score"}
            </span>
            <SourceBadge source={job.source} />
          </div>
        </div>
      </div>

      <div className="mt-8 flex gap-0 overflow-x-auto border-b border-rule">
        {TABS.map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTab(t)}
            className={`shrink-0 px-4 py-2 text-sm font-medium transition ${
              tab === t
                ? "border-b-2 border-accent text-accent"
                : "text-ink-muted hover:text-ink"
            }`}
          >
            {t}
          </button>
        ))}
      </div>

      {error && <p className="mt-4 text-sm text-bad">{error}</p>}

      {tab === "Overview" && (
        <div className="mt-6 grid gap-6 lg:grid-cols-3">
          <div className="lg:col-span-2">
            <JobOverview job={job} />
          </div>

          <aside className="space-y-4 border border-rule bg-paper-raised p-4">
            <h2 className="font-mono text-[11px] font-medium uppercase tracking-wider text-ink-muted">
              Actions
            </h2>

            <div>
              <label className="block font-mono text-[10px] uppercase tracking-wider text-ink-muted">
                Status
              </label>
              <select
                disabled={busy}
                value={job.status}
                onChange={(e) =>
                  void patchJob({ status: e.target.value })
                }
                className="mt-1 w-full border border-rule bg-paper px-3 py-2 text-sm text-ink disabled:opacity-50"
              >
                {statusOptions.map((s) => (
                  <option key={s} value={s}>
                    {s.charAt(0).toUpperCase() + s.slice(1)}
                  </option>
                ))}
              </select>
            </div>

            {showInterviewInput && (
              <div>
                <label className="block font-mono text-[10px] uppercase tracking-wider text-ink-muted">
                  Interview date & time
                </label>
                <input
                  type="datetime-local"
                  disabled={busy}
                  value={toDatetimeLocal(job.interview_at)}
                  onChange={(e) => {
                    const val = e.target.value;
                    void patchJob({
                      interview_at: val ? new Date(val).toISOString() : null,
                    });
                  }}
                  className="mt-1 w-full border border-rule bg-paper px-3 py-2 text-sm text-ink disabled:opacity-50"
                />
              </div>
            )}

            <div>
              <label className="block font-mono text-[10px] uppercase tracking-wider text-ink-muted">
                Notes
              </label>
              <textarea
                value={notes}
                onChange={(e) => {
                  setNotes(e.target.value);
                  setNotesSaved(false);
                }}
                onBlur={() => {
                  void (async () => {
                    const updated = await patchJob({ notes });
                    if (updated) setNotesSaved(true);
                  })();
                }}
                rows={5}
                placeholder="Interview prep, recruiter contacts, follow-ups…"
                className="mt-1 w-full border border-rule bg-paper px-3 py-2 text-sm text-ink"
              />
              {notesSaved && (
                <p className="mt-1 text-xs text-good">Saved</p>
              )}
            </div>
          </aside>
        </div>
      )}

      {tab === "Apply Helper" && (
        <div className="mt-8 max-w-3xl">
          <ApplyHelper
            job={job}
            initialFormAnswers={latestFormAnswers}
            visionSupported={visionSupported}
          />
        </div>
      )}

      {tab === "Chat" && (
        <div className="mt-8 max-w-3xl">
          <ChatPanel jobId={job.id} active={tab === "Chat"} />
        </div>
      )}
    </div>
  );
}
