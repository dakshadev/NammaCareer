"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

const links = [
  { href: "/review", label: "Review", icon: "◎" },
  { href: "/pipeline", label: "Pipeline", icon: "▦" },
  { href: "/sources", label: "Activity & Sources", icon: "⚙" },
];

export function Sidebar() {
  const pathname = usePathname();
  const [pending, setPending] = useState(0);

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

  return (
    <aside className="flex w-48 shrink-0 flex-col border-r border-border bg-bg px-3 py-6 sm:w-56 sm:px-4 sm:py-8">
      <Link href="/review" className="mb-8 block px-2 sm:mb-10">
        <span className="font-display text-xl tracking-tight text-ink sm:text-2xl">
          NammaCareer
          <span className="ml-1.5 inline-block h-2 w-2 rounded-full bg-accent align-middle" />
        </span>
        <span className="mt-1 block font-mono text-[10px] uppercase tracking-wider text-ink-muted">
          Mission control
        </span>
      </Link>

      <nav className="flex flex-col gap-0.5">
        {links.map((link) => {
          const active =
            pathname === link.href || pathname.startsWith(`${link.href}/`);
          return (
            <Link
              key={link.href}
              href={link.href}
              className={`flex items-center justify-between border-l-2 px-2.5 py-2 text-sm transition-colors ${
                active
                  ? "border-accent bg-chip font-medium text-accent"
                  : "border-transparent text-ink-muted hover:bg-surface hover:text-ink"
              }`}
            >
              <span className="flex min-w-0 items-center gap-2">
                <span className="font-mono text-xs opacity-70" aria-hidden>
                  {link.icon}
                </span>
                <span className="truncate">{link.label}</span>
              </span>
              {link.href === "/review" && pending > 0 && (
                <span className="ml-1 shrink-0 rounded-control bg-accent px-1.5 py-0.5 font-mono text-[10px] font-medium text-bg">
                  {pending}
                </span>
              )}
            </Link>
          );
        })}
      </nav>
    </aside>
  );
}
