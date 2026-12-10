/**
 * Sources that cover onsite jobs in Pakistan (Lahore, Islamabad, Rawalpindi).
 * Both need a free API key; if the key is missing the source is skipped.
 */
import { agentConfig } from "@/agent.config";
import type { RawJob } from "../types";
import { htmlToText, toDate } from "../text";
import { fetchWithTimeout, getJson } from "./http";

/* ---------------- JSearch (Google for Jobs: LinkedIn, Indeed, Glassdoor, Rozee…) ---------------- */
interface JSearchJob {
  job_id: string;
  job_title?: string;
  employer_name?: string;
  job_publisher?: string;
  job_apply_link?: string;
  job_google_link?: string;
  job_description?: string;
  job_is_remote?: boolean;
  work_arrangement?: string;
  job_city?: string;
  job_state?: string;
  job_country?: string;
  job_location?: string;
  job_posted_at_datetime_utc?: string;
  job_posted_at_timestamp?: number;
  job_required_experience?: {
    no_experience_required?: boolean;
    required_experience_in_months?: number | null;
  };
  required_experience_years?: number | null;
  seniority_level?: string | null;
}

export function mapJSearchJob(j: JSearchJob): RawJob {
  const months = j.job_required_experience?.required_experience_in_months;
  let sourceMinYears: number | null = null;
  if (typeof j.required_experience_years === "number") sourceMinYears = j.required_experience_years;
  else if (typeof months === "number") sourceMinYears = Math.round((months / 12) * 10) / 10;
  else if (j.job_required_experience?.no_experience_required) sourceMinYears = 0;

  const remote =
    j.job_is_remote === true || /remote/i.test(j.work_arrangement || "")
      ? true
      : j.job_is_remote === false || /onsite|on-site|hybrid/i.test(j.work_arrangement || "")
        ? false
        : null;
  const location =
    j.job_location || [j.job_city, j.job_state, j.job_country].filter(Boolean).join(", ") || "Pakistan";

  return {
    source: "jsearch",
    externalId: j.job_id,
    title: j.job_title || "",
    company: j.employer_name || "",
    location: remote ? `Remote (${location})` : location,
    remote,
    url: j.job_apply_link || j.job_google_link || "",
    description: htmlToText(j.job_description),
    descriptionHtml: j.job_description,
    postedAt: toDate(j.job_posted_at_datetime_utc ?? j.job_posted_at_timestamp),
    sourceMinYears,
    seniorityHint: j.seniority_level || null,
  };
}

export async function fetchJSearch(): Promise<RawJob[]> {
  const key = process.env.RAPIDAPI_KEY;
  const cfg = agentConfig.sources.jsearch;
  if (!key || !cfg.enabled) return [];
  const host = "jsearch.p.rapidapi.com";
  const headers = { "X-RapidAPI-Key": key, "X-RapidAPI-Host": host };
  const out = new Map<string, RawJob>();
  const errors: string[] = [];

  // Sequential on purpose: the free plan rate-limits bursts.
  for (const q of cfg.queries) {
    const params = new URLSearchParams({
      query: q,
      page: "1",
      num_pages: "1",
      country: cfg.country,
      date_posted: cfg.datePosted,
    });
    try {
      let res = await fetchWithTimeout(`https://${host}/search-v2?${params}`, { headers });
      if (res.status === 404) res = await fetchWithTimeout(`https://${host}/search?${params}`, { headers });
      if (!res.ok) throw new Error(`JSearch HTTP ${res.status}: ${(await res.text()).slice(0, 120)}`);
      const body = (await res.json()) as { data?: JSearchJob[] | { jobs?: JSearchJob[] } };
      const list = Array.isArray(body.data) ? body.data : body.data?.jobs || [];
      for (const j of list) if (j?.job_id) out.set(j.job_id, mapJSearchJob(j));
    } catch (e) {
      errors.push((e as Error).message);
      if (/HTTP 4(01|03|29)/.test((e as Error).message)) break; // bad key or quota used up
    }
  }
  if (!out.size && errors.length) throw new Error(errors[0]);
  return [...out.values()];
}

/* ---------------- Jooble ---------------- */
interface JoobleJob {
  id: string | number;
  title?: string;
  company?: string;
  location?: string;
  snippet?: string;
  link?: string;
  type?: string;
  updated?: string;
  source?: string;
}

export async function fetchJooble(): Promise<RawJob[]> {
  const key = process.env.JOOBLE_API_KEY;
  const cfg = agentConfig.sources.jooble;
  if (!key || !cfg.enabled) return [];
  const out = new Map<string, RawJob>();
  const errors: string[] = [];
  for (const q of cfg.queries) {
    try {
      const body = await getJson<{ jobs?: JoobleJob[] }>(`https://${cfg.host}/api/${key}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ keywords: q.keywords, location: q.location }),
      });
      for (const j of body.jobs || []) {
        const loc = j.location || q.location;
        const remote = /remote/i.test(`${loc} ${j.type || ""}`) ? true : loc ? false : null;
        out.set(String(j.id), {
          source: "jooble",
          externalId: String(j.id),
          title: htmlToText(j.title),
          company: j.company || "",
          location: loc,
          remote,
          url: j.link || "",
          // Jooble only returns a short snippet, so the AI sees less detail here.
          description: htmlToText(j.snippet),
          descriptionHtml: j.snippet,
          postedAt: toDate(j.updated),
        });
      }
    } catch (e) {
      errors.push((e as Error).message);
    }
  }
  if (!out.size && errors.length) throw new Error(errors[0]);
  return [...out.values()];
}
