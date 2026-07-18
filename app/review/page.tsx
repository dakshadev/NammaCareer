import { Suspense } from "react";
import { ReviewQueue } from "@/components/ReviewQueue";
import { loadTodayData } from "@/lib/today";
import type { Metadata } from "next";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const metadata: Metadata = { title: "Review" };

export default async function ReviewPage() {
  let today;
  try {
    today = await loadTodayData();
  } catch {
    today = {
      nextInterview: null,
      deadlinesSoon: 0,
      toReview: 0,
      lastHunt: null,
    };
  }

  return (
    <Suspense
      fallback={
        <div className="flex h-full flex-1 px-4 py-6 font-mono text-sm text-ink-muted">
          Loading review queue…
        </div>
      }
    >
      <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden">
        <ReviewQueue today={today} />
      </div>
    </Suspense>
  );
}
