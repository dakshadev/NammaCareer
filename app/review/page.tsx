import { ReviewQueue } from "@/components/ReviewQueue";
import type { Metadata } from "next";

export const metadata: Metadata = { title: "Review" };

export default function ReviewPage() {
  return <ReviewQueue />;
}
