export type TodayInterview = {
  id: string;
  company: string | null;
  interview_at: string;
};

export type TodayHunt = {
  target: string;
  jobs_found: number;
  started_at: string;
};

export type TodayData = {
  nextInterview: TodayInterview | null;
  deadlinesSoon: number;
  toReview: number;
  lastHunt: TodayHunt | null;
};

function daysUntil(iso: string): number {
  return Math.ceil((Date.parse(iso) - Date.now()) / (1000 * 60 * 60 * 24));
}

export function formatRelativeDays(iso: string): string {
  const days = daysUntil(iso);
  if (days <= 0) return "today";
  if (days === 1) return "1d";
  return `${days}d`;
}

export function formatRelativeTime(iso: string): string {
  const ms = Date.now() - Date.parse(iso);
  if (ms < 0) return "just now";
  const mins = Math.floor(ms / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days === 1) return "1d ago";
  return `${days}d ago`;
}
