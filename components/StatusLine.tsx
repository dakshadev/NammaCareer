"use client";

import { useEffect, useState } from "react";

type Props = {
  line: string;
  running?: boolean;
  details?: React.ReactNode;
  detailsLabel?: string;
  className?: string;
};

/** One human status line with optional fade-swap + details disclosure. */
export function StatusLine({
  line,
  running,
  details,
  detailsLabel = "details",
  className = "",
}: Props) {
  const [shown, setShown] = useState(line);
  const [fade, setFade] = useState(false);

  useEffect(() => {
    if (line === shown) return;
    setFade(true);
    const t = setTimeout(() => {
      setShown(line);
      setFade(false);
    }, 140);
    return () => clearTimeout(t);
  }, [line, shown]);

  return (
    <div className={className}>
      <p
        className={`flex items-center gap-2 text-sm text-ink transition-opacity duration-150 ${
          fade ? "opacity-0" : "opacity-100"
        }`}
      >
        {running && (
          <span
            className="inline-block h-1.5 w-1.5 shrink-0 bg-accent animate-pulse-dot"
            aria-hidden
          />
        )}
        <span>{shown}</span>
      </p>
      {details != null && (
        <details className="mt-1.5">
          <summary className="cursor-pointer font-mono text-[10px] uppercase tracking-wider text-ink-muted hover:text-ink">
            {detailsLabel}
          </summary>
          <div className="mt-1.5 max-h-48 overflow-auto border border-rule bg-paper p-2 font-mono text-[11px] leading-relaxed text-ink-muted">
            {details}
          </div>
        </details>
      )}
    </div>
  );
}
