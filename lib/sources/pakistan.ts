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
  job_apply_is_direct?: boolean;
  apply_options?: { publisher?: string; apply_link?: string; is_direct?: boolean }[];
  employer_website?: string | null;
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

const hostOf = (u?: string | null) => {
  try {
    return new URL(u || "").hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return "";
  }
};

/**
 * Picks an apply link on a free platform (company site, LinkedIn, Indeed, Glassdoor…).
 * Returns null when the job is only listed on paid or reseller sites.
 */
export function pickFreeApplyLink(j: JSearchJob, cfg = agentConfig.sources.jsearch): string | null {
  const options = [
    { publisher: j.job_publisher, apply_link: j.job_apply_link, is_direct: j.job_apply_is_direct },
    ...(j.apply_options || []),
  ]
    .filter((o) => o.apply_link && /^https?:\/\//i.test(o.apply_link))
    .filter((o) => {
      const name = `${o.publisher || ""} ${hostOf(o.apply_link)}`.toLowerCase();
      return !cfg.paidOrResellers.some((p) => name.includes(p.toLowerCase()));
    });

  const companyHost = hostOf(j.employer_website);
  const platformRank = (o: (typeof options)[number]) => {
    const name = `${o.publisher || ""} ${hostOf(o.apply_link)}`.toLowerCase();
    return cfg.freePlatforms.findIndex((p) => name.includes(p.toLowerCase()));
  };

  if (cfg.allowCompanySite) {
    const direct = options.find(
      (o) =>
        o.is_direct === true ||
        (companyHost && (hostOf(o.apply_link) === companyHost || hostOf(o.apply_link).endsWith(`.${companyHost}`))),
    );
    if (direct) return direct.apply_link!;
  }
  const ranked = options
    .map((o) => ({ o, r: platformRank(o) }))
    .filter((x) => x.r >= 0)
    .sort((a, b) => a.r - b.r);
  return ranked[0]?.o.apply_link || null;
}

/** Jobs listed only on paid or reseller sites become leads, or null when those are turned off. */
export function mapJSearchJob(j: JSearchJob, cfg = agentConfig.sources.jsearch): RawJob | null {
  const freeUrl = pickFreeApplyLink(j, cfg);
  const resellerUrl = cfg.includeResellerLeads
    ? [j.job_apply_link, ...(j.apply_options || []).map((o) => o.apply_link)].find((u) => u && /^https?:\/\//i.test(u))
    : undefined;
  const url = freeUrl || resellerUrl;
  if (!url) return null;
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
    url,
    reseller: !freeUrl,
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
  let paidOnly = 0;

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
      for (const j of list) {
        if (!j?.job_id) continue;
        const mapped = mapJSearchJob(j);
        if (mapped) out.set(j.job_id, mapped);
        else paidOnly++;
      }
    } catch (e) {
      errors.push((e as Error).message);
      if (/HTTP 4(01|03|29)/.test((e as Error).message)) break; // bad key or quota used up
    }
  }
  if (paidOnly) console.log(`JSearch: skipped ${paidOnly} jobs listed only on paid or reseller sites`);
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
