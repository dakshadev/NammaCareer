"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

const links = [
  { href: "/review", label: "Review" },
  { href: "/pipeline", label: "Pipeline" },
  { href: "/sources", label: "Activity" },
];

function initials(name: string | null | undefined) {
  if (!name?.trim()) return "?";
  const parts = name.trim().split(/\s+/).slice(0, 2);
  return parts.map((p) => p[0]?.toUpperCase() ?? "").join("") || "?";
}

export function Sidebar() {
  const pathname = usePathname();
  const [pending, setPending] = useState(0);
  const [name, setName] = useState<string | null>(null);

  const loadPending = useCallback(async () => {
    try {
      const res = await fetch("/api/jobs");
      const data = await res.json();
      if (res.ok) {
        const count =
          data.counts?.in_review ??
          (data.jobs ?? []).filter(
            (j: { status: string }) => j.status === "in_review"
          ).length;
        setPending(count);
      }
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    loadPending();
    const handler = () => void loadPending();
    window.addEventListener("nammacareer:jobs-updated", handler);
    return () => window.removeEventListener("nammacareer:jobs-updated", handler);
  }, [loadPending]);

  useEffect(() => {
    fetch("/api/profile")
      .then(async (res) => {
        const data = await res.json();
        if (res.ok) {
          setName(data.profile?.resume_parsed?.name ?? null);
        }
      })
      .catch(() => undefined);
  }, []);

  return (
    <aside className="flex h-full w-48 shrink-0 flex-col overflow-hidden border-r border-rule bg-surface px-3 py-6 sm:w-56 sm:px-4 sm:py-8">
      <Link href="/review" className="mb-8 block shrink-0 px-2 sm:mb-10">
        <span className="font-display text-xl tracking-tight text-ink sm:text-2xl">
          NammaCareer
        </span>
        <span className="mt-1 block font-mono text-[10px] uppercase tracking-wider text-ink-muted">
          Job desk
        </span>
      </Link>

      <nav className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto">
        {links.map((link) => {
          const active =
            pathname === link.href || pathname.startsWith(`${link.href}/`);
          return (
            <Link
              key={link.href}
              href={link.href}
              className={`flex items-center justify-between border-l-2 px-2.5 py-2 text-sm transition-colors ${
                active
                  ? "border-accent font-medium text-accent"
                  : "border-transparent text-ink-muted hover:bg-surface-2 hover:text-ink"
              }`}
            >
              <span className="truncate">{link.label}</span>
              {link.href === "/review" && pending > 0 && (
                <span className="ml-1 shrink-0 font-mono text-[10px] font-medium text-accent">
                  {pending}
                </span>
              )}
            </Link>
          );
        })}
      </nav>

      <div className="mt-auto shrink-0 border-t border-rule pt-3">
        <Link
          href="/settings"
          className={`flex items-center gap-2.5 px-2 py-2 transition-colors ${
            pathname === "/settings" || pathname.startsWith("/settings/")
              ? "text-accent"
              : "text-ink hover:text-accent"
          }`}
        >
          <span
            className="flex h-8 w-8 shrink-0 items-center justify-center border border-rule bg-bg font-mono text-[11px] font-medium text-ink"
            aria-hidden
          >
            {initials(name)}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-medium">
              {name ?? "Profile"}
            </span>
            <span className="mt-0.5 flex items-center gap-1 font-mono text-[10px] uppercase tracking-wider text-ink-muted">
              Settings
              <svg
                width="12"
                height="12"
                viewBox="0 0 16 16"
                fill="none"
                aria-hidden
                className="opacity-70"
              >
                <path
                  d="M6.5 2.5l.4 1.4a4.5 4.5 0 011.7 0l.4-1.4.9.4-.4 1.4a4.5 4.5 0 011.2 1.2l1.4-.4.4.9-1.4.4a4.5 4.5 0 010 1.7l1.4.4-.4.9-1.4-.4a4.5 4.5 0 01-1.2 1.2l.4 1.4-.9.4-.4-1.4a4.5 4.5 0 01-1.7 0l-.4 1.4-.9-.4.4-1.4a4.5 4.5 0 01-1.2-1.2l-1.4.4-.4-.9 1.4-.4a4.5 4.5 0 010-1.7L2.5 6.9l.4-.9 1.4.4a4.5 4.5 0 011.2-1.2L5.1 2.9l.9-.4z"
                  stroke="currentColor"
                  strokeWidth="1"
                />
                <circle cx="8" cy="8" r="1.5" stroke="currentColor" strokeWidth="1" />
              </svg>
            </span>
          </span>
        </Link>
      </div>
    </aside>
  );
}
