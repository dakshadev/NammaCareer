"use client";

import Link from "next/link";
import { useCallback, useState } from "react";
import { ApplyHelper } from "@/components/ApplyHelper";
import { ChatPanel } from "@/components/ChatPanel";
import { isDeadlineSoon, jobScoreClass } from "@/components/JobCard";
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

function statusPillClass(status: JobStatus) {
  const map: Partial<Record<JobStatus, string>> = {
    approved: "bg-chip text-accent",
    applied: "bg-surface-2 text-ink",
    interview: "bg-surface-2 text-warn",
    offer: "bg-surface-2 text-good",
    closed: "bg-surface-2 text-ink-muted",
    declined: "bg-surface-2 text-bad",
  };
  return map[status] ?? "bg-surface-2 text-ink-muted";
}

function eligibilityLabel(check: string | null) {
  if (check === "eligible") return { text: "Eligible", className: "text-good" };
  if (check === "not_eligible") return { text: "Not eligible", className: "text-bad" };
  return { text: "Unclear", className: "text-warn" };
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
  const [tab, setTab] = useState<Tab>("Overview");
  const [job, setJob] = useState(initialJob);
  const [notes, setNotes] = useState(initialJob.notes ?? "");
  const [notesSaved, setNotesSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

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

  const eligibility = eligibilityLabel(job.eligibility_check);
  const reasons = Array.isArray(job.fit_reasons) ? job.fit_reasons : [];
  const flags = Array.isArray(job.flags) ? job.flags : [];
  const deadlineHot = isDeadlineSoon(job.deadline);
  const showInterviewInput = ["approved", "applied", "interview"].includes(
    job.status
  );

  const statusOptions = STATUS_OPTIONS.includes(job.status)
    ? STATUS_OPTIONS
    : [job.status, ...STATUS_OPTIONS];

  const parsedFields: { label: string; value: React.ReactNode }[] = [
    { label: "Location", value: job.location ?? "—" },
    { label: "Job type", value: job.job_type ?? "—" },
    { label: "Stipend / salary", value: job.stipend_salary ?? "—" },
    {
      label: "Deadline",
      value: job.deadline ? (
        <span className={deadlineHot ? "font-medium text-bad" : undefined}>
          {deadlineHot ? "⏰ " : ""}
          {job.deadline}
        </span>
      ) : (
        "—"
      ),
    },
    { label: "Apply method", value: job.apply_method ?? "—" },
    {
      label: "Apply URL",
      value: job.apply_url ? (
        <a
          href={job.apply_url}
          target="_blank"
          rel="noopener noreferrer"
          className="text-accent hover:text-accent-hover"
        >
          {job.apply_url}
        </a>
      ) : (
        "—"
      ),
    },
    {
      label: "Source",
      value: job.source_url ? (
        <a
          href={job.source_url}
          target="_blank"
          rel="noopener noreferrer"
          className="text-accent hover:text-accent-hover"
        >
          View source
        </a>
      ) : (
        "—"
      ),
    },
  ];

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link
            href="/pipeline"
            className="text-sm text-accent hover:text-accent-hover"
          >
            ← Back to pipeline
          </Link>
          <h1 className="mt-2 font-display text-3xl text-ink">
            {job.company ?? "Unknown"} — {job.role ?? "Role TBD"}
          </h1>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <span
              className={`rounded-control px-3 py-1 font-mono text-xs font-medium uppercase tracking-wider capitalize ${statusPillClass(job.status)}`}
            >
              {job.status.replace("_", " ")}
            </span>
            <span
              className={`rounded-control px-3 py-1 font-mono text-sm font-medium tabular-nums ${jobScoreClass(job.match_score)}`}
            >
              {job.match_score != null ? `Match ${job.match_score}` : "No score"}
            </span>
            <SourceBadge source={job.source} />
          </div>
        </div>
      </div>

      <div className="mt-8 flex gap-1 overflow-x-auto border-b border-border">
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
        <div className="mt-8 grid gap-8 lg:grid-cols-3">
          <div className="space-y-6 lg:col-span-2">
            {job.jd_summary && (
              <section>
                <h2 className="font-mono text-[11px] font-medium uppercase tracking-wider text-ink-muted">
                  Summary
                </h2>
                <p className="mt-2 text-ink">{job.jd_summary}</p>
              </section>
            )}

            <section>
              <h2 className="font-mono text-[11px] font-medium uppercase tracking-wider text-ink-muted">
                Eligibility
              </h2>
              <p className={`mt-2 font-medium ${eligibility.className}`}>
                {eligibility.text}
              </p>
              {job.eligibility_notes && (
                <p className="mt-1 text-sm text-ink-muted">
                  {job.eligibility_notes}
                </p>
              )}
              {job.eligibility_raw && (
                <p className="mt-2 text-sm text-ink-muted">
                  Criteria: {job.eligibility_raw}
                </p>
              )}
            </section>

            {reasons.length > 0 && (
              <section>
                <h2 className="font-mono text-[11px] font-medium uppercase tracking-wider text-ink-muted">
                  Fit reasons
                </h2>
                <ul className="mt-2 space-y-1 text-sm text-ink-muted">
                  {reasons.map((r) => (
                    <li key={r}>
                      <span className="mr-1.5 text-accent">▸</span>
                      {r}
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {flags.length > 0 && (
              <section>
                <h2 className="font-mono text-[11px] font-medium uppercase tracking-wider text-ink-muted">
                  Flags
                </h2>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {flags.map((f) => (
                    <span
                      key={f}
                      className="rounded-control border border-border bg-surface-2 px-2 py-0.5 text-xs text-warn"
                    >
                      {f}
                    </span>
                  ))}
                </div>
              </section>
            )}

            <section>
              <h2 className="font-mono text-[11px] font-medium uppercase tracking-wider text-ink-muted">
                Parsed fields
              </h2>
              <dl className="mt-3 grid gap-3 sm:grid-cols-2">
                {parsedFields.map(({ label, value }) => (
                  <div
                    key={label}
                    className="rounded-control border border-border bg-surface px-3 py-2"
                  >
                    <dt className="font-mono text-[10px] uppercase tracking-wider text-ink-muted">
                      {label}
                    </dt>
                    <dd className="mt-0.5 font-mono text-sm text-ink">{value}</dd>
                  </div>
                ))}
              </dl>
            </section>

            {job.raw_content && (
              <details className="rounded-card border border-border bg-surface px-4 py-3">
                <summary className="cursor-pointer font-mono text-xs uppercase tracking-wider text-ink-muted">
                  Raw source content
                </summary>
                <pre className="mt-3 max-h-64 overflow-auto whitespace-pre-wrap font-mono text-xs text-ink-muted">
                  {job.raw_content}
                </pre>
              </details>
            )}
          </div>

          <aside className="space-y-5 rounded-card border border-border bg-surface p-5">
            <h2 className="font-mono text-[11px] font-medium uppercase tracking-wider text-ink">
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
                className="mt-1 w-full rounded-control border border-border bg-surface-2 px-3 py-2 text-sm text-ink disabled:opacity-50"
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
                  className="mt-1 w-full rounded-control border border-border bg-surface-2 px-3 py-2 text-sm text-ink disabled:opacity-50"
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
                className="mt-1 w-full rounded-control border border-border bg-surface-2 px-3 py-2 text-sm text-ink"
              />
              {notesSaved && (
                <p className="mt-1 text-xs text-good">Saved ✓</p>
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
