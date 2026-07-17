"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

const links = [
  { href: "/review", label: "Review", icon: "📥" },
  { href: "/pipeline", label: "Pipeline", icon: "📊" },
  { href: "/sources", label: "Sources", icon: "⚙️" },
];

export function Sidebar() {
  const pathname = usePathname();
  const [pending, setPending] = useState(0);

  const loadPending = useCallback(async () => {
    try {
      const res = await fetch("/api/jobs");
      const data = await res.json();
      if (res.ok) {
        const count = (data.jobs ?? []).filter(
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
    <aside className="flex w-48 shrink-0 flex-col border-r border-ink/10 bg-surface/80 px-4 py-6 backdrop-blur-sm sm:w-56 sm:px-5 sm:py-8">
      <Link href="/review" className="mb-8 block sm:mb-10">
        <span className="font-display text-xl tracking-tight text-ink sm:text-2xl">
          NammaCareer
        </span>
        <span className="mt-0.5 block text-[10px] text-ink-muted sm:text-xs">
          AI career assistant
        </span>
      </Link>

      <nav className="flex flex-col gap-1">
        {links.map((link) => {
          const active =
            pathname === link.href || pathname.startsWith(`${link.href}/`);
          return (
            <Link
              key={link.href}
              href={link.href}
              className={`flex items-center justify-between rounded-md px-3 py-2 text-sm transition-colors ${
                active
                  ? "bg-accent/15 font-medium text-accent"
                  : "text-ink-muted hover:bg-surface-muted hover:text-ink"
              }`}
            >
              <span>
                <span className="mr-1.5" aria-hidden>
                  {link.icon}
                </span>
                {link.label}
              </span>
              {link.href === "/review" && pending > 0 && (
                <span className="rounded-full bg-accent px-1.5 py-0.5 text-[10px] font-semibold text-white">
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
