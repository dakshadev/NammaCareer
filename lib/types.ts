export type JobSource =
  | "email"
  | "notion_watchlist"
  | "search"
  | "manual"
  | "hunter_ats"
  | "hunter_web"
  | "hunter_search";

export type JobStatus =
  | "pending"
  | "parsed_claiming"
  | "parsed"
  | "evaluated_claiming"
  | "evaluated"
  | "in_review"
  | "approved"
  | "declined"
  | "applied"
  | "interview"
  | "offer"
  | "closed"
  | "error";

export type FormQuestion = {
  question: string;
  type: string;
  answer: string;
};

export type FormAnswersRow = {
  id: string;
  job_id: string;
  created_at: string;
  form_url: string | null;
  questions: FormQuestion[];
};

export type Job = {
  id: string;
  created_at: string;
  source: JobSource;
  source_ref: string | null;
  source_url: string | null;
  source_url_hash: string | null;
  raw_content: string | null;
  company: string | null;
  role: string | null;
  location: string | null;
  job_type: string | null;
  stipend_salary: string | null;
  deadline: string | null;
  eligibility_raw: string | null;
  jd_summary: string | null;
  apply_url: string | null;
  apply_method: string | null;
  match_score: number | null;
  fit_reasons: string[] | null;
  eligibility_check: string | null;
  eligibility_notes: string | null;
  flags: string[] | null;
  status: JobStatus;
  error_message: string | null;
  applied_at: string | null;
  interview_at: string | null;
  notes: string | null;
};
