import { isDeadlineSoon } from "@/components/JobCard";
import type { Job } from "@/lib/types";

function eligibilityLabel(check: string | null) {
  if (check === "eligible") return { text: "Eligible", className: "text-good" };
  if (check === "not_eligible") return { text: "Not eligible", className: "text-bad" };
  return { text: "Unclear", className: "text-warn" };
}

type Props = {
  job: Job;
  /** denser layout for inbox pane */
  compact?: boolean;
};

/** Shared Overview body — used by JobTabs and Review split-pane detail. */
export function JobOverview({ job, compact }: Props) {
  const eligibility = eligibilityLabel(job.eligibility_check);
  const reasons = Array.isArray(job.fit_reasons) ? job.fit_reasons : [];
  const flags = Array.isArray(job.flags) ? job.flags : [];
  const deadlineHot = isDeadlineSoon(job.deadline);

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

  const sectionGap = compact ? "space-y-4" : "space-y-6";

  return (
    <div className={sectionGap}>
      {job.jd_summary && (
        <section>
          <h2 className="font-mono text-[11px] font-medium uppercase tracking-wider text-ink-muted">
            Summary
          </h2>
          <p className="mt-1.5 text-sm text-ink sm:text-base">{job.jd_summary}</p>
        </section>
      )}

      <section>
        <h2 className="font-mono text-[11px] font-medium uppercase tracking-wider text-ink-muted">
          Eligibility
        </h2>
        <p className={`mt-1.5 font-medium ${eligibility.className}`}>
          {eligibility.text}
        </p>
        {job.eligibility_notes && (
          <p className="mt-1 text-sm text-ink-muted">{job.eligibility_notes}</p>
        )}
        {job.eligibility_raw && (
          <p className="mt-1.5 text-sm text-ink-muted">
            Criteria: {job.eligibility_raw}
          </p>
        )}
      </section>

      {reasons.length > 0 && (
        <section>
          <h2 className="font-mono text-[11px] font-medium uppercase tracking-wider text-ink-muted">
            Fit reasons
          </h2>
          <ul className="mt-1.5 space-y-1 text-sm text-ink-muted">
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
          <div className="mt-1.5 flex flex-wrap gap-1.5">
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
        <dl className="mt-2 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {parsedFields.map(({ label, value }) => (
            <div
              key={label}
              className="rounded-control border border-border bg-surface px-2.5 py-1.5"
            >
              <dt className="font-mono text-[10px] uppercase tracking-wider text-ink-muted">
                {label}
              </dt>
              <dd className="mt-0.5 truncate font-mono text-sm text-ink">{value}</dd>
            </div>
          ))}
        </dl>
      </section>

      {job.raw_content && (
        <details className="rounded-card border border-border bg-surface px-3 py-2.5">
          <summary className="cursor-pointer font-mono text-xs uppercase tracking-wider text-ink-muted">
            Raw source content
          </summary>
          <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap font-mono text-xs text-ink-muted">
            {job.raw_content}
          </pre>
        </details>
      )}
    </div>
  );
}
