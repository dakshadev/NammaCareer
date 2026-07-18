import type { Metadata } from "next";

export const metadata: Metadata = { title: "Activity" };

export default function SourcesLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
