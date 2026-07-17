"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const links = [
  { href: "/review", label: "Review" },
  { href: "/pipeline", label: "Pipeline" },
  { href: "/sources", label: "Sources" },
];

export function Sidebar() {
  const pathname = usePathname();

  return (
    <aside className="flex w-56 shrink-0 flex-col border-r border-ink/10 bg-surface/80 px-5 py-8 backdrop-blur-sm">
      <Link href="/review" className="mb-10 block">
        <span className="font-display text-2xl tracking-tight text-ink">
          NammaCareer
        </span>
      </Link>

      <nav className="flex flex-col gap-1">
        {links.map((link) => {
          const active = pathname === link.href || pathname.startsWith(`${link.href}/`);
          return (
            <Link
              key={link.href}
              href={link.href}
              className={`rounded-md px-3 py-2 text-sm transition-colors ${
                active
                  ? "bg-accent/15 font-medium text-accent"
                  : "text-ink-muted hover:bg-surface-muted hover:text-ink"
              }`}
            >
              {link.label}
            </Link>
          );
        })}
      </nav>
    </aside>
  );
}
