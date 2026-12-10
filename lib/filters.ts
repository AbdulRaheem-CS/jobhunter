import type { AgentConfig } from "@/agent.config";
import type { RawJob } from "./types";
import { hasWord } from "./text";

const NUMBER_WORDS: Record<string, number> = {
  zero: 0,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  fifteen: 15,
};

const NUM = "(\\d{1,2}(?:\\.\\d)?|zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen)";
/** Not the upper end of a range like "2-3 years" (that one is handled by the range pattern). */
const NOT_RANGE_END = "(?<![\\d]\\s*\\+?\\s*(?:-|to)\\s*)(?<![a-z\\d])";
const YEARS = "(?:years?|yrs?)";

function toNum(s: string): number {
  const n = NUMBER_WORDS[s.toLowerCase()];
  return n !== undefined ? n : parseFloat(s);
}

/**
 * Reads the minimum years of experience a posting asks for.
 * "3-5 years" → 3, "2+ years" → 2, "minimum of 4 years" → 4.
 * When several are mentioned (e.g. "5+ years overall, 2 years React"),
 * the highest minimum wins, because that is the real bar.
 * Returns null when no requirement is stated.
 */
export function extractMinYears(text: string): number | null {
  if (!text) return null;
  const t = text.toLowerCase().replace(/[–—]/g, "-");
  const mins: number[] = [];

  const patterns: RegExp[] = [
    // 3-5 years / 3 to 5 years / 2 - 3 yrs
    new RegExp(`${NUM}\\s*\\+?\\s*(?:-|to)\\s*${NUM}\\s*\\+?\\s*${YEARS}`, "g"),
    // 2+ years of experience / 3 years experience / 2 years' experience / 4+ yrs exp
    new RegExp(
      `${NOT_RANGE_END}${NUM}\\s*\\+?\\s*(?:\\(\\d+\\)\\s*)?\\+?\\s*${YEARS}['’]?\\s*(?:of\\s+)?(?:[a-z.\\-/]+\\s+){0,4}?(?:experience|exp\\b)`,
      "g",
    ),
    // minimum (of) 3 years / at least 2 years / min. 2 years
    new RegExp(`(?:minimum|at least|min\\.?|atleast|no less than)\\s*(?:of\\s*)?${NUM}\\s*\\+?\\s*${YEARS}`, "g"),
    // experience: 2 years / experience of 3+ years / experience required: 3-4 years
    new RegExp(`experience\\s*(?:required|needed)?\\s*[:\\-]?\\s*(?:of\\s*)?${NUM}\\s*\\+?\\s*(?:-|to)?\\s*(?:\\d{1,2})?\\s*\\+?\\s*${YEARS}`, "g"),
  ];

  for (const re of patterns) {
    for (const m of t.matchAll(re)) {
      const n = toNum(m[1]);
      if (Number.isFinite(n) && n >= 0 && n <= 20) mins.push(n);
    }
  }

  if (!mins.length) {
    if (/\b(fresh(ers?)?|fresh graduates?|no (prior )?experience (required|needed)|entry[- ]level)\b/.test(t)) return 0;
    return null;
  }
  return Math.max(...mins);
}

export interface RuleResult {
  pass: boolean;
  reason: string;
  ruleMinYears: number | null;
}

function padded(s: string) {
  return ` ${s.toLowerCase()} `;
}

export function titleMatches(title: string, cfg: AgentConfig): { ok: boolean; reason: string } {
  const t = padded(title);

  for (const w of cfg.excludeTitleWords) {
    if (hasWord(title, w.trim())) return { ok: false, reason: `Title looks senior ("${w.trim()}")` };
  }
  for (const w of cfg.excludeStackWords) {
    if (hasWord(title, w)) return { ok: false, reason: `Different stack in title ("${w}")` };
  }
  if (!cfg.allowInternships && /\b(intern|internship|trainee)\b/i.test(title)) {
    return { ok: false, reason: "Internship/trainee role" };
  }
  if (cfg.roleKeywords.some((k) => t.includes(k.toLowerCase()))) return { ok: true, reason: "" };

  const isDevTitle = /\b(developer|engineer|programmer|dev)\b/i.test(title);
  const hasTech = cfg.techKeywords.some((k) => hasWord(title, k));
  if (isDevTitle && hasTech) return { ok: true, reason: "" };

  return { ok: false, reason: "Title is not a full-stack / MERN / web developer role" };
}

export function techMatches(job: RawJob, cfg: AgentConfig): boolean {
  const blob = `${job.title}\n${job.description}`;
  return cfg.techKeywords.some((k) => hasWord(blob, k));
}

export function locationMatches(job: RawJob, cfg: AgentConfig): { ok: boolean; reason: string } {
  const loc = (job.location || "").toLowerCase().trim();
  const inCity = cfg.onsiteCities.some((c) => loc.includes(c));

  if (job.remote === false) {
    return inCity
      ? { ok: true, reason: "" }
      : { ok: false, reason: `Onsite outside your cities (${job.location || "unknown"})` };
  }

  // Remote or unknown
  if (inCity) return { ok: true, reason: "" };
  if (!loc || loc === "remote") return { ok: true, reason: "" };
  if (cfg.remoteAllowedRegions.some((r) => loc.includes(r))) return { ok: true, reason: "" };
  if (job.remote === null && /pakistan/.test(loc)) return { ok: true, reason: "" };
  return { ok: false, reason: `Not open to Pakistan (${job.location})` };
}

export function isTooOld(job: RawJob, cfg: AgentConfig, now = new Date()): boolean {
  if (!job.postedAt) return false;
  const ageDays = (now.getTime() - job.postedAt.getTime()) / 86_400_000;
  return ageDays > cfg.maxJobAgeDays;
}

/** Quick, free checks that run before any AI call. */
export function applyRules(job: RawJob, cfg: AgentConfig, now = new Date()): RuleResult {
  const ruleMinYears =
    job.sourceMinYears != null ? job.sourceMinYears : extractMinYears(job.description);

  const title = titleMatches(job.title, cfg);
  if (!title.ok) return { pass: false, reason: title.reason, ruleMinYears };

  if (job.seniorityHint && /\b(senior|lead|principal|staff|director|executive|manager)\b/i.test(job.seniorityHint)) {
    const juniorToo = /\b(entry|junior|mid)\b/i.test(job.seniorityHint);
    if (!juniorToo) return { pass: false, reason: `Seniority: ${job.seniorityHint}`, ruleMinYears };
  }

  if (isTooOld(job, cfg, now)) return { pass: false, reason: `Posted over ${cfg.maxJobAgeDays} days ago`, ruleMinYears };

  const loc = locationMatches(job, cfg);
  if (!loc.ok) return { pass: false, reason: loc.reason, ruleMinYears };

  if (!techMatches(job, cfg)) return { pass: false, reason: "No JavaScript/TypeScript stack mentioned", ruleMinYears };

  // A clear 4+ years requirement is rejected without spending an AI call.
  // 3 years is borderline (the AI decides), 0-2 passes.
  if (ruleMinYears != null && ruleMinYears >= cfg.maxYearsExperience + 2) {
    return { pass: false, reason: `Asks for ${ruleMinYears}+ years`, ruleMinYears };
  }

  return { pass: true, reason: "", ruleMinYears };
}
