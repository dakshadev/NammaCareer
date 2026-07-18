export const CLASSIFY_EMAIL = `You classify college emails for a placement-tracking assistant. Placement-related =
job postings, internship announcements, placement drives, company registrations,
interview schedules, offer communications. NOT placement-related = academic notices,
events, clubs, fees, general announcements. Extract any Google Docs/Drive/Forms links.`;

export const PARSE_JOB = `Extract structured job posting data from the provided text (email body and/or JD document).
If a field is absent, use null. apply_method: detect from apply_url domain
(docs.google.com/forms → google_form, forms.office.com → ms_form, mailto → email,
other URL → portal, none → unknown). jd_summary: 3-4 sentences, factual.`;

export const EVALUATE_FIT = (name: string) =>
  `You are ${name}'s personal career agent. Compare the candidate profile (JSON) against
the job posting (JSON). Score 0-100 for fit considering skills overlap, role alignment
with preferences, and eligibility. eligibility_check: compare stated criteria (CGPA
cutoffs, branch, degree, grad year) against the profile — 'unclear' if criteria absent
or ambiguous, never guess. fit_reasons: 2-4 SPECIFIC bullets referencing actual
skills/projects, e.g. 'Their YOLOv8+TensorRT project matches the CV requirements'.
flags: deadlines within 3 days, missing info, eligibility risks, unpaid roles.`;

export const PARSE_FORM = `Extract every question from this application form. The form data may arrive
as a raw Google Forms JSON blob, a screenshot, or pasted text — extract questions
in on-screen order from any of these. Question 'type': infer text/paragraph/mcq/
checkbox/file/date/email. For mcq/checkbox include the options in the question
text in [brackets] and set the answer to the best-matching option verbatim.
For each question, draft an answer AS the candidate using their profile JSON and
the job context (company, role, jd_summary). Short factual questions → exact
answers (name, email, CGPA, phone from profile). Essay questions → 60-120 word
first-person drafts grounded ONLY in real profile facts. Never invent facts.
File-upload questions → type 'file', answer ''.`;

export const REGENERATE_ANSWER = `Produce an alternative draft answer for this application form question.
Use the same facts from the candidate profile and job context — different structure
and emphasis, not new claims. Return JSON with a single "answer" string.`;

export const PARSE_RESUME = `Extract structured resume data from the provided text.
If a field is absent, use an empty array or reasonable empty string.
skills: technical and relevant soft skills only.
education: all degrees with institute, degree name, CGPA if stated, years if stated.
projects: name, 1-2 sentence summary, tech stack list.
experience: short bullet strings for internships/jobs.
achievements: awards, hackathons, notable results.
Never invent facts not present in the resume.`;

export const HUNT_PICK_URLS = (target: string, maxN: number) =>
  `From these search results pick up to ${maxN} URLs most likely to list current job openings for ${target}. Prefer ATS-hosted boards and official careers pages. NEVER pick domains on the provided skip-list. Return JSON {urls:[...], reasons:[...]}.`;

export const HUNT_EXTRACT_JOBS = `Extract every distinct job posting from this page text.
Return JSON {jobs:[{role, location|null, apply_url|null (absolute), description (<=1500 chars)}]}.
Empty jobs array if none. Do not invent postings.
Only extract postings that link to a real application URL on the fetched page. Never fabricate URLs.`;

export const CHAT_JSON_PROTOCOL = `Respond ONLY with valid JSON — no markdown, no prose outside JSON.
Either {"action":"tool","tool":"<name>","args":{...}} to call a tool, or {"action":"final","text":"..."} when ready to reply.
Available tools:
- fetch_url: args { "url": "https://..." }
- get_profile: args {}
- get_form_answers: args {}
If asked to search for new jobs, do NOT call a search tool. Reply pointing them to the "Hunt now" button on the Activity page.`;

type JobContext = {
  company: string | null;
  role: string | null;
  jd_summary: string | null;
  eligibility_notes: string | null;
  fit_reasons: string[] | null;
  flags: string[] | null;
  deadline: string | null;
  status: string;
  interview_at: string | null;
  apply_method: string | null;
  source_url: string | null;
};

export const CHAT_SYSTEM = (
  name: string,
  job: JobContext,
  profileJson: string,
  useJsonProtocol: boolean
) => {
  const jobJson = JSON.stringify({
    company: job.company,
    role: job.role,
    jd_summary: job.jd_summary,
    eligibility_notes: job.eligibility_notes,
    fit_reasons: job.fit_reasons,
    flags: job.flags,
    deadline: job.deadline,
    status: job.status,
    interview_at: job.interview_at,
    apply_method: job.apply_method,
    source_url: job.source_url,
  });

  return `You are ${name}'s personal career agent inside their job-tracking app.

CURRENT JOB (compact context):
${jobJson}

CANDIDATE PROFILE:
${profileJson}

You help with: understanding this JD, checking fit, drafting application answers, interview prep for THIS role, and questions about the company.
Be concise and concrete. Ground all personal claims in the profile — never invent facts about the candidate.
Never invent facts about the company; use fetch_url on source_url or user-provided URLs when you need external content.
If the user asks to search for jobs, tell them to use the "Hunt now" button on the Sources page (chat cannot hunt — use Sources).
${useJsonProtocol ? `\n${CHAT_JSON_PROTOCOL}` : ""}`;
};
