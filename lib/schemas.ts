import { z } from "zod";

export const EmailClassification = z.object({
  is_placement_related: z.boolean(),
  confidence: z.number().min(0).max(1),
  contains_job_posting: z.boolean(),
  doc_links: z.array(z.string()).default([]),
});

const nullableString = z.preprocess(
  (v) => (v === undefined ? null : v),
  z.string().nullable()
);

export const ParsedJob = z.object({
  company: z.string(),
  role: z.string(),
  location: nullableString,
  job_type: nullableString,
  stipend_salary: nullableString,
  deadline: nullableString,
  eligibility_raw: nullableString,
  jd_summary: z.string(),
  apply_url: nullableString,
  apply_method: z.enum([
    "google_form",
    "ms_form",
    "portal",
    "email",
    "unknown",
  ]),
});

export const Evaluation = z.object({
  match_score: z.number().min(0).max(100),
  fit_reasons: z.array(z.string()).min(2).max(4),
  eligibility_check: z.enum(["eligible", "not_eligible", "unclear"]),
  eligibility_notes: z.preprocess(
    (v) => (v == null ? "" : v),
    z.string()
  ),
  flags: z.preprocess((v) => (v == null ? [] : v), z.array(z.string())),
});

export const FormQuestionItem = z.object({
  question: z.string(),
  type: z.string(),
  answer: z.string(),
});

export const FormQuestions = z.object({
  questions: z.array(FormQuestionItem),
});

export const JobPatch = z
  .object({
    status: z
      .enum([
        "pending",
        "approved",
        "applied",
        "interview",
        "offer",
        "closed",
        "declined",
      ])
      .optional(),
    notes: z.string().optional(),
    interview_at: z.string().nullable().optional(),
  })
  .strict();

export const RegenerateAnswer = z.object({
  answer: z.string(),
});

export const ParseFormBody = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("url"), url: z.string().url() }),
  z.object({ kind: z.literal("image"), dataUrl: z.string().min(1) }),
  z.object({ kind: z.literal("text"), content: z.string().min(1) }),
  z.object({
    kind: z.literal("regenerate"),
    question: z.string().min(1),
    currentAnswer: z.string(),
  }),
]);

export const FormAnswerPatch = z.object({
  formAnswersId: z.string().uuid(),
  questionIndex: z.number().int().min(0),
  answer: z.string(),
});

export const ResumeParsed = z.object({
  name: z.string(),
  skills: z.array(z.string()),
  education: z.array(
    z.object({
      institute: z.string(),
      degree: z.string(),
      cgpa: z.string().nullable(),
      years: z.string().nullable(),
    })
  ),
  projects: z.array(
    z.object({
      name: z.string(),
      summary: z.string(),
      tech: z.array(z.string()),
    })
  ),
  experience: z.array(z.string()),
  achievements: z.array(z.string()),
});

export const LlmPing = z.object({
  ok: z.literal(true),
  ping: z.string(),
});

export const HuntPickUrls = z.object({
  urls: z.array(z.string()),
  reasons: z.array(z.string()).default([]),
});

export const HuntExtractedJob = z.object({
  role: z.string(),
  location: nullableString,
  apply_url: nullableString,
  description: z.string(),
});

export const HuntExtractJobs = z.object({
  jobs: z.array(HuntExtractedJob).default([]),
});

export const ChatAction = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("tool"),
    tool: z.enum(["fetch_url", "get_profile", "get_form_answers"]),
    args: z.record(z.unknown()).default({}),
  }),
  z.object({
    action: z.literal("final"),
    text: z.string(),
  }),
]);

export type ResumeParsedType = z.infer<typeof ResumeParsed>;
