import type { ReactNode } from "react";

type Props = {
  children: ReactNode;
  className?: string;
  /** Tighter vertical padding for dense panes (e.g. Review inbox). */
  dense?: boolean;
};

/** Centered content shell — max 1400px, never full-bleed. */
export function PageShell({ children, className = "", dense }: Props) {
  return (
    <div
      className={`mx-auto w-full max-w-[1400px] ${
        dense ? "px-3 py-4 sm:px-6 sm:py-5" : "px-4 py-6 sm:px-8 sm:py-8"
      } ${className}`}
    >
      {children}
    </div>
  );
}
