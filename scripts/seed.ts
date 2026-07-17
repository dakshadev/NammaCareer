/**
 * Seed demo data for NammaCareer (idempotent).
 *
 * Local:
 *   npx tsx scripts/seed.ts
 *
 * Production (env vars from Vercel — no .env.local):
 *   npx vercel env pull .env.production.local --environment=production
 *   npx tsx scripts/seed.ts --env-file .env.production.local
 *
 * Or with exported vars:
 *   $env:NEXT_PUBLIC_SUPABASE_URL="..."; $env:SUPABASE_SERVICE_ROLE_KEY="..."; npx tsx scripts/seed.ts --prod
 *
 * Unseed:
 *   npx tsx scripts/unseed.ts [--env-file .env.production.local | --prod]
 */
import { createHash } from "crypto";
import { createClient } from "@supabase/supabase-js";
import { clearSeedData, loadEnvFromArgs, SEED_TAG } from "./seed-lib";

loadEnvFromArgs();

const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY!;
if (!url || !key) {
  console.error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY");
  process.exit(1);
}

const supabase = createClient(url, key, {
  auth: { persistSession: false, autoRefreshToken: false },
});

function hashUrl(u: string) {
  return createHash("md5").update(u).digest("hex");
}

const interviewAt = new Date();
interviewAt.setDate(interviewAt.getDate() + 2);

const jobs = [
  {
    source: "email",
    source_ref: "seed-email-kruti",
    source_url: "https://example.com/jobs/kruti-ai",
    company: "Kruti AI",
    role: "AI Engineering Intern",
    location: "Bengaluru",
    job_type: "internship",
    stipend_salary: "₹40,000/mo",
    deadline: "in 5 days",
    eligibility_raw: "CGPA >= 7.0, CSE/ECE",
    jd_summary:
      "Build and ship computer-vision prototypes for retail analytics. Work with PyTorch models and edge deployment. Mentorship from founding engineers.",
    apply_url: "https://forms.gle/seed-kruti",
    apply_method: "google_form",
    match_score: 88,
    fit_reasons: [
      "YOLOv8 + TensorRT project aligns with CV prototype work",
      "Python/ML stack matches internship stack",
      "Bengaluru internship preference fit",
    ],
    eligibility_check: "eligible",
    eligibility_notes: "CGPA and branch criteria satisfied.",
    flags: [],
    status: "in_review",
    notes: SEED_TAG,
    raw_content: "SEED: Kruti AI internship email body",
  },
  {
    source: "notion_watchlist",
    source_ref: "seed-notion-sarvam",
    source_url: "https://example.com/jobs/sarvam",
    company: "Sarvam AI",
    role: "ML Intern — Speech",
    location: "Bengaluru / Hybrid",
    job_type: "internship",
    stipend_salary: "₹50,000/mo",
    deadline: "2026-08-01",
    eligibility_raw: "Strong Python; interest in speech/NLP",
    jd_summary:
      "Contribute to Indic speech models: data pipelines, evaluation harnesses, and fine-tuning experiments. Collaborate with research and product.",
    apply_url: "https://sarvam.ai/careers",
    apply_method: "portal",
    match_score: 76,
    fit_reasons: [
      "Deep learning coursework and projects transfer to speech ML",
      "Python + experimentation experience fits fine-tuning work",
    ],
    eligibility_check: "eligible",
    eligibility_notes: "No hard CGPA cutoff stated.",
    flags: [],
    status: "in_review",
    notes: SEED_TAG,
    raw_content: "SEED: Sarvam watchlist hit",
  },
  {
    source: "search",
    source_ref: "seed-search-fractal",
    source_url: "https://example.com/jobs/fractal",
    company: "Fractal Analytics",
    role: "Data Science Intern",
    location: "Remote",
    job_type: "internship",
    stipend_salary: "₹25,000/mo",
    deadline: "in 2 days",
    eligibility_raw: "Any engineering degree",
    jd_summary:
      "Support client analytics engagements: EDA, feature engineering, and dashboarding. Fast-paced consulting environment.",
    apply_url: "https://fractal.ai/careers",
    apply_method: "portal",
    match_score: 62,
    fit_reasons: [
      "Solid Python/data skills cover core internship tasks",
      "Remote location matches preference",
    ],
    eligibility_check: "eligible",
    eligibility_notes: "Broad eligibility.",
    flags: ["deadline in 2 days"],
    status: "in_review",
    notes: SEED_TAG,
    raw_content: "SEED: Fractal search result",
  },
  {
    source: "manual",
    source_ref: "seed-manual-quantiphi",
    source_url: "https://example.com/jobs/quantiphi",
    company: "Quantiphi",
    role: "ML Engineer Intern",
    location: "Bengaluru",
    job_type: "internship",
    stipend_salary: "₹30,000/mo",
    deadline: "2026-07-25",
    eligibility_raw: "Minimum CGPA 8.5; 2026 batch only",
    jd_summary:
      "Assist ML delivery teams on AWS-based solutions. Requires strong academics and cloud familiarity.",
    apply_url: "mailto:campus@quantiphi.com",
    apply_method: "email",
    match_score: 41,
    fit_reasons: [
      "Role is ML-adjacent but CGPA cutoff is a hard blocker",
      "Limited cloud certification evidence in profile",
    ],
    eligibility_check: "not_eligible",
    eligibility_notes: "Requires CGPA 8.5+; profile below cutoff.",
    flags: ["requires 8.5+ CGPA"],
    status: "in_review",
    notes: SEED_TAG,
    raw_content: "SEED: Quantiphi manual paste",
  },
  {
    source: "email",
    source_ref: "seed-approved-navan",
    company: "Navi",
    role: "SDE Intern",
    location: "Bengaluru",
    job_type: "internship",
    stipend_salary: "₹45,000/mo",
    match_score: 80,
    fit_reasons: ["Strong coding fundamentals", "Bengaluru internship fit"],
    eligibility_check: "eligible",
    eligibility_notes: "Eligible",
    flags: [],
    status: "approved",
    notes: SEED_TAG,
    jd_summary: "Backend internship on consumer fintech services.",
    raw_content: "SEED approved",
  },
  {
    source: "search",
    source_ref: "seed-approved-razorpay",
    company: "Razorpay",
    role: "Product Intern",
    location: "Bengaluru",
    job_type: "internship",
    stipend_salary: "₹40,000/mo",
    match_score: 70,
    fit_reasons: ["Analytical projects transferable", "Product curiosity signals"],
    eligibility_check: "eligible",
    eligibility_notes: "Eligible",
    flags: [],
    status: "approved",
    notes: SEED_TAG,
    jd_summary: "Product internship supporting payments growth experiments.",
    raw_content: "SEED approved 2",
  },
  {
    source: "manual",
    source_ref: "seed-applied-meesho",
    company: "Meesho",
    role: "Data Intern",
    location: "Bengaluru",
    job_type: "internship",
    stipend_salary: "₹35,000/mo",
    match_score: 68,
    fit_reasons: ["SQL/Python fit", "Marketplace analytics interest"],
    eligibility_check: "eligible",
    eligibility_notes: "Eligible",
    flags: [],
    status: "applied",
    applied_at: new Date().toISOString(),
    notes: SEED_TAG,
    jd_summary: "Analytics internship for seller growth metrics.",
    raw_content: "SEED applied",
  },
  {
    source: "email",
    source_ref: "seed-applied-zoho",
    company: "Zoho",
    role: "ML Intern",
    location: "Chennai / Remote",
    job_type: "internship",
    stipend_salary: "₹20,000/mo",
    match_score: 72,
    fit_reasons: ["ML coursework match", "Remote-friendly"],
    eligibility_check: "eligible",
    eligibility_notes: "Eligible",
    flags: [],
    status: "applied",
    applied_at: new Date().toISOString(),
    notes: SEED_TAG,
    jd_summary: "Applied ML internship across Zoho product suite.",
    raw_content: "SEED applied 2",
  },
  {
    source: "notion_watchlist",
    source_ref: "seed-interview-cogni",
    company: "CogniTensor",
    role: "Computer Vision Intern",
    location: "Bengaluru",
    job_type: "internship",
    stipend_salary: "₹35,000/mo",
    match_score: 85,
    fit_reasons: [
      "Direct CV project overlap with role",
      "Edge inference experience relevant",
    ],
    eligibility_check: "eligible",
    eligibility_notes: "Eligible",
    flags: [],
    status: "interview",
    interview_at: interviewAt.toISOString(),
    notes: SEED_TAG,
    jd_summary: "CV internship on industrial inspection models.",
    raw_content: "SEED interview",
  },
  {
    source: "search",
    source_ref: "seed-closed-freshworks",
    company: "Freshworks",
    role: "Software Intern",
    location: "Chennai",
    job_type: "internship",
    stipend_salary: "₹30,000/mo",
    match_score: 55,
    fit_reasons: ["General software fit", "Location less preferred"],
    eligibility_check: "eligible",
    eligibility_notes: "Eligible",
    flags: [],
    status: "closed",
    notes: SEED_TAG,
    jd_summary: "Closed — timing missed.",
    raw_content: "SEED closed",
  },
  {
    source: "email",
    source_ref: "seed-error-private-doc",
    company: null,
    role: null,
    status: "error",
    error_message: "JD document is private — paste manually",
    notes: SEED_TAG,
    raw_content: "SEED error: private Google Doc linked in mail",
    match_score: null,
    fit_reasons: null,
    eligibility_check: null,
    eligibility_notes: null,
    flags: null,
  },
];

async function main() {
  const removed = await clearSeedData(supabase);
  if (removed > 0) console.log(`Cleared ${removed} previous seed job(s).`);

  console.log(`Seeding ${jobs.length} jobs...`);

  for (const job of jobs) {
    const row: Record<string, unknown> = {
      ...job,
      source_url_hash: job.source_url ? hashUrl(job.source_url) : null,
    };

    const { error } = await supabase.from("jobs").insert(row);
    if (error) {
      console.error(`FAIL ${job.source_ref ?? job.company}:`, error.message);
      process.exit(1);
    }
    console.log(`OK ${job.source_ref} → ${job.status}`);
  }

  const { data: interviewJob } = await supabase
    .from("jobs")
    .select("id")
    .eq("source_ref", "seed-interview-cogni")
    .maybeSingle();

  if (interviewJob?.id) {
    await supabase.from("chat_messages").insert([
      {
        job_id: interviewJob.id,
        role: "user",
        content: "Prep me for this interview",
      },
      {
        job_id: interviewJob.id,
        role: "assistant",
        content:
          "Focus on your YOLOv8+TensorRT project: latency numbers, dataset choices, and failure modes. Expect questions on industrial inspection false positives and how you'd validate on-edge.",
      },
    ]);
    console.log("Seeded chat on interview job (CogniTensor)");
  }

  const { data: appliedJob } = await supabase
    .from("jobs")
    .select("id")
    .eq("source_ref", "seed-applied-meesho")
    .maybeSingle();

  if (appliedJob?.id) {
    await supabase.from("form_answers").insert({
      job_id: appliedJob.id,
      form_url: "https://forms.gle/seed-meesho",
      questions: [
        {
          question: "Full name",
          type: "text",
          answer: "R Daksha Subramanya",
        },
        {
          question: "Why do you want this role?",
          type: "paragraph",
          answer:
            "I want to apply my Python and SQL analytics skills to marketplace seller growth problems at Meesho, building on my data pipeline project experience.",
        },
        {
          question: "CGPA",
          type: "text",
          answer: "9.2",
        },
      ],
    });
    console.log("Seeded form_answers on applied job (Meesho)");
  }

  const { count } = await supabase
    .from("jobs")
    .select("*", { count: "exact", head: true })
    .eq("notes", SEED_TAG);

  console.log(`Done. Seed jobs in DB: ${count}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
