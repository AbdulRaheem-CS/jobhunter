import { agentConfig } from "@/agent.config";
import type { JobDoc, Profile } from "../types";
import { truncate } from "../text";
import { callAI, parseJsonLoose } from "./index";

export function profileSummary(p: Profile): string {
  const lines = [
    `Name: ${p.fullName || "(not set)"}`,
    p.headline && `Headline: ${p.headline}`,
    p.yearsExperience && `Years of experience: ${p.yearsExperience}`,
    p.city && `Based in: ${p.city}, Pakistan`,
    p.skills && `Skills: ${p.skills}`,
    p.notes && `Other notes: ${p.notes}`,
    p.cvText && `CV:\n${truncate(p.cvText, 6000)}`,
  ];
  return lines.filter(Boolean).join("\n");
}

/* ---------------- Screening (batched) ---------------- */

export interface ScreenResult {
  id: string;
  minYearsRequired: number | null;
  seniority: string;
  stackMatch: boolean;
  locationOk: boolean;
  fit: number;
  applyEmail: string | null;
  reason: string;
}

const SCREEN_SYSTEM = `You screen job postings for one job seeker and answer only with JSON.
For each posting decide:
- minYearsRequired: the minimum years of professional experience the posting REQUIRES (not "nice to have"). Number, or null if not stated.
- seniority: one of "intern", "junior", "mid", "senior", "unknown".
- stackMatch: true only if the main work is web development with JavaScript/TypeScript (e.g. React, Next.js, Node.js, Express, MongoDB, MERN, Vue, Angular). False for roles centered on PHP, Java, .NET, Python, mobile apps, data, DevOps, QA, design or sales.
- locationOk: true if the candidate (living in Pakistan) can take it: remote jobs open worldwide / Asia / Pakistan, or onsite/hybrid in ${agentConfig.onsiteCities.join(", ")}. False if limited to other countries or cities.
- fit: 0-100, how well the candidate's CV matches the role's must-haves.
- applyEmail: the email address the posting asks applicants to send a CV/application to, copied exactly; null if the posting gives no such address.
- reason: max 18 words, plain English, why it fits or not.
Answer format: {"results":[{"id":"...","minYearsRequired":2,"seniority":"junior","stackMatch":true,"locationOk":true,"fit":80,"applyEmail":null,"reason":"..."}]}`;

export async function screenJobs(
  jobs: Pick<JobDoc, "_id" | "title" | "company" | "location" | "remote" | "description">[],
  profile: Profile,
): Promise<{ results: ScreenResult[]; provider: string }> {
  const postings = jobs
    .map(
      (j) =>
        `### id: ${j._id}\nTitle: ${j.title}\nCompany: ${j.company}\nLocation: ${j.location} (${
          j.remote === true ? "remote" : j.remote === false ? "onsite/hybrid" : "unclear"
        })\nDescription:\n${truncate(j.description, 3500)}`,
    )
    .join("\n\n");
  const user = `CANDIDATE\n${profileSummary(profile)}\n\nThe candidate wants roles needing ${agentConfig.maxYearsExperience} years of experience or less.\n\nPOSTINGS (${jobs.length})\n${postings}\n\nReturn one result per posting id.`;
  const { text, provider } = await callAI(SCREEN_SYSTEM, user, { json: true });
  const parsed = parseJsonLoose<{ results?: ScreenResult[] }>(text);
  return { results: Array.isArray(parsed.results) ? parsed.results : [], provider };
}

/* ---------------- Writing ---------------- */

function signature(p: Profile, email: string): string {
  return [
    p.fullName,
    p.headline,
    p.phone && `Phone/WhatsApp: ${p.phone}`,
    email && `Email: ${email}`,
    p.linkedin && `LinkedIn: ${p.linkedin}`,
    p.github && `GitHub: ${p.github}`,
    p.portfolio && `Portfolio: ${p.portfolio}`,
  ]
    .filter(Boolean)
    .join("\n");
}

const WRITE_RULES = `Rules:
- Plain text, no markdown, no emojis, no placeholders like [Company].
- Use only facts from the candidate's CV/profile. Never invent experience, numbers, degrees or projects.
- Pick the 2-3 CV points that best match this posting's requirements and mention them concretely.
- Confident and polite, not over-the-top. No clichés such as "I am writing to express my interest".
- Use the hiring company's name; if unknown, write "your team".`;

export async function writeApplicationEmail(
  job: Pick<JobDoc, "title" | "company" | "location" | "description">,
  profile: Profile,
  senderEmail: string,
): Promise<{ subject: string; body: string; provider: string }> {
  const system = `You write short job application emails on behalf of a candidate. Answer only with JSON: {"subject":"...","body":"..."}.
The CV is attached to the email, so say so once.
Length: 110-170 words before the signature.
End the body with "Best regards," then a blank line, then exactly this signature:
${signature(profile, senderEmail)}
${WRITE_RULES}`;
  const user = `CANDIDATE\n${profileSummary(profile)}\n\nJOB\nTitle: ${job.title}\nCompany: ${job.company}\nLocation: ${job.location}\nDescription:\n${truncate(job.description, 5000)}\n\nSubject format: "Application for ${job.title} – ${profile.fullName || "Candidate"}" (adjust only if the posting asks for a specific subject line; if it does, use that).`;
  const { text, provider } = await callAI(system, user, { json: true });
  const out = parseJsonLoose<{ subject?: string; body?: string }>(text);
  if (!out.subject || !out.body) throw new Error("AI draft was missing subject or body");
  return { subject: out.subject.trim(), body: out.body.trim(), provider };
}

export async function writeCoverLetter(
  job: Pick<JobDoc, "title" | "company" | "location" | "description">,
  profile: Profile,
  senderEmail: string,
): Promise<string> {
  const system = `You write a short cover letter a candidate can paste into an online application form.
Length: 150-220 words. Start with "Dear Hiring Team," (or the hiring manager's name if the posting gives it). End with "Best regards," and the candidate's name, phone and email:
${signature(profile, senderEmail)}
${WRITE_RULES}`;
  const user = `CANDIDATE\n${profileSummary(profile)}\n\nJOB\nTitle: ${job.title}\nCompany: ${job.company}\nLocation: ${job.location}\nDescription:\n${truncate(job.description, 5000)}`;
  const { text } = await callAI(system, user);
  return text.trim();
}

export async function writeFollowUp(
  job: Pick<JobDoc, "title" | "company" | "draft" | "sentAt">,
  profile: Profile,
): Promise<{ subject: string; body: string }> {
  const subject = job.draft?.subject?.startsWith("Re:") ? job.draft.subject : `Re: ${job.draft?.subject || job.title}`;
  const system = `You write a brief, polite follow-up to a job application email that got no reply. 50-80 words, plain text, no pressure, restate interest in one sentence and offer to share more work samples or join a quick call. End with "Best regards," and the candidate's name. Answer only with the email body text.`;
  const user = `Candidate: ${profile.fullName}\nRole: ${job.title} at ${job.company}\nOriginal email sent: ${job.sentAt?.toDateString() || "recently"}\nOriginal email:\n${job.draft?.body || ""}`;
  try {
    const { text } = await callAI(system, user);
    return { subject, body: text.trim() };
  } catch {
    return { subject, body: templateFollowUp(job, profile) };
  }
}

/* ---------------- Templates (used when no AI is available) ---------------- */

export function templateEmail(job: Pick<JobDoc, "title" | "company">, p: Profile, senderEmail: string) {
  const company = job.company || "your team";
  const skills = p.skills || "React, Node.js, Express, MongoDB and TypeScript";
  const subject = `Application for ${job.title} – ${p.fullName || "Candidate"}`;
  const body = `Dear Hiring Team,

I would like to apply for the ${job.title} role at ${company}. I am a ${p.headline || "full stack JavaScript developer"}${
    p.yearsExperience ? ` with ${p.yearsExperience} of experience` : ""
  }, working mainly with ${skills}.

I build complete web applications end to end, from REST APIs and databases to responsive React interfaces, and I am comfortable picking up new tools quickly. My CV is attached, and you can see my work through the links below.

I would be glad to talk about how I can contribute to ${company}. Thank you for your time.

Best regards,

${signature(p, senderEmail)}`;
  return { subject, body };
}

function templateFollowUp(job: Pick<JobDoc, "title" | "company">, p: Profile) {
  return `Dear Hiring Team,

I wanted to follow up on my application for the ${job.title} role at ${job.company || "your company"}. I am still very interested and would be happy to share more work samples or join a short call at your convenience.

Best regards,
${p.fullName}`;
}
