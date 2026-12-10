/**
 * Free remote job boards (no API key needed).
 * Each board asks for attribution: the dashboard shows the source name and
 * always links to the board's own posting URL.
 */
import { XMLParser } from "fast-xml-parser";
import type { RawJob } from "../types";
import { htmlToText, toDate } from "../text";
import { getJson, getText } from "./http";

/* ---------------- Remotive ---------------- */
// Asks for at most ~4 requests a day, so one request per run.
interface RemotiveJob {
  id: number;
  url: string;
  title: string;
  company_name: string;
  job_type?: string;
  publication_date?: string;
  candidate_required_location?: string;
  description?: string;
}

export async function fetchRemotive(): Promise<RawJob[]> {
  const data = await getJson<{ jobs?: RemotiveJob[] }>(
    "https://remotive.com/api/remote-jobs?category=software-dev&limit=300",
  );
  return (data.jobs || []).map((j) => ({
    source: "remotive" as const,
    externalId: String(j.id),
    title: j.title || "",
    company: j.company_name || "",
    location: j.candidate_required_location || "Remote",
    remote: true,
    url: j.url,
    description: htmlToText(j.description),
    descriptionHtml: j.description,
    postedAt: toDate(j.publication_date),
  }));
}

/* ---------------- Remote OK ---------------- */
interface RemoteOkJob {
  id?: string | number;
  slug?: string;
  epoch?: number;
  date?: string;
  company?: string;
  position?: string;
  description?: string;
  location?: string;
  url?: string;
  apply_url?: string;
  legal?: string;
}

export async function fetchRemoteOk(): Promise<RawJob[]> {
  const data = await getJson<RemoteOkJob[]>("https://remoteok.com/api");
  return (Array.isArray(data) ? data : [])
    .filter((j) => j && j.position && !j.legal)
    .map((j) => ({
      source: "remoteok" as const,
      externalId: String(j.id ?? j.slug),
      title: j.position || "",
      company: j.company || "",
      location: j.location || "Remote",
      remote: true,
      url: j.url || (j.slug ? `https://remoteok.com/remote-jobs/${j.slug}` : "https://remoteok.com"),
      description: htmlToText(j.description),
      descriptionHtml: j.description,
      postedAt: toDate(j.epoch ?? j.date),
    }));
}

/* ---------------- Jobicy ---------------- */
interface JobicyJob {
  id: number;
  url: string;
  jobTitle: string;
  companyName: string;
  jobGeo?: string;
  jobLevel?: string;
  jobExcerpt?: string;
  jobDescription?: string;
  pubDate?: string;
}

export async function fetchJobicy(): Promise<RawJob[]> {
  const tags = ["javascript", "react", "node", "full stack", "typescript"];
  const out = new Map<string, RawJob>();
  const results = await Promise.allSettled(
    tags.map((tag) =>
      getJson<{ jobs?: JobicyJob[] }>(`https://jobicy.com/api/v2/remote-jobs?count=100&tag=${encodeURIComponent(tag)}`),
    ),
  );
  const errors: string[] = [];
  for (const r of results) {
    if (r.status === "rejected") {
      errors.push(String(r.reason?.message || r.reason));
      continue;
    }
    for (const j of r.value.jobs || []) {
      out.set(String(j.id), {
        source: "jobicy",
        externalId: String(j.id),
        title: htmlToText(j.jobTitle),
        company: htmlToText(j.companyName),
        location: j.jobGeo || "Remote",
        remote: true,
        url: j.url,
        description: htmlToText(j.jobDescription || j.jobExcerpt),
        descriptionHtml: j.jobDescription,
        postedAt: toDate(j.pubDate),
        seniorityHint: j.jobLevel || null,
      });
    }
  }
  if (!out.size && errors.length) throw new Error(errors[0]);
  return [...out.values()];
}

/* ---------------- Himalayas ---------------- */
// Searching with country=PK returns jobs open to applicants in Pakistan.
interface HimalayasJob {
  title: string;
  companyName: string;
  companySlug?: string;
  seniority?: string[] | string;
  locationRestrictions?: (string | { name?: string })[];
  description?: string;
  excerpt?: string;
  pubDate?: number | string;
  applicationLink?: string;
  guid?: string;
}

export async function fetchHimalayas(): Promise<RawJob[]> {
  const queries = ["full stack developer", "mern stack", "react node developer", "javascript developer", "web developer"];
  const out = new Map<string, RawJob>();
  const results = await Promise.allSettled(
    queries.map((q) =>
      getJson<{ jobs?: HimalayasJob[] }>(
        `https://himalayas.app/jobs/api/search?q=${encodeURIComponent(q)}&country=PK&sort=recent`,
      ),
    ),
  );
  const errors: string[] = [];
  for (const r of results) {
    if (r.status === "rejected") {
      errors.push(String(r.reason?.message || r.reason));
      continue;
    }
    for (const j of r.value.jobs || []) {
      const id = j.guid || j.applicationLink || `${j.companySlug}-${j.title}`;
      const restrictions = (j.locationRestrictions || [])
        .map((l) => (typeof l === "string" ? l : l?.name || ""))
        .filter(Boolean);
      const seniority = Array.isArray(j.seniority) ? j.seniority.join(", ") : j.seniority || null;
      out.set(id, {
        source: "himalayas",
        externalId: id,
        title: j.title || "",
        company: j.companyName || "",
        location: restrictions.length ? restrictions.join(", ") : "Worldwide",
        remote: true,
        // Himalayas requires apply actions to use applicationLink.
        url: j.applicationLink || j.guid || "https://himalayas.app/jobs",
        description: htmlToText(j.description || j.excerpt),
        descriptionHtml: j.description,
        postedAt: toDate(j.pubDate),
        seniorityHint: seniority,
      });
    }
  }
  if (!out.size && errors.length) throw new Error(errors[0]);
  return [...out.values()];
}

/* ---------------- We Work Remotely (RSS) ---------------- */
interface RssItem {
  title?: string;
  link?: string;
  guid?: string | { "#text"?: string };
  pubDate?: string;
  description?: string;
  region?: string;
  country?: string;
}

export function parseWwrRss(xml: string): RawJob[] {
  const parser = new XMLParser({ ignoreAttributes: true, processEntities: true, htmlEntities: true });
  const doc = parser.parse(xml);
  let items: RssItem[] = doc?.rss?.channel?.item || [];
  if (!Array.isArray(items)) items = [items];
  return items
    .filter((i) => i && i.title)
    .map((i) => {
      const fullTitle = String(i.title);
      const colon = fullTitle.indexOf(":");
      const company = colon > 0 ? fullTitle.slice(0, colon).trim() : "";
      const title = colon > 0 ? fullTitle.slice(colon + 1).trim() : fullTitle;
      const guid = typeof i.guid === "string" ? i.guid : i.guid?.["#text"];
      const location = [i.region, i.country].filter(Boolean).join(" / ") || "Remote";
      return {
        source: "weworkremotely" as const,
        externalId: String(guid || i.link),
        title,
        company,
        location,
        remote: true,
        url: String(i.link || guid || "https://weworkremotely.com"),
        description: htmlToText(i.description),
        descriptionHtml: i.description,
        postedAt: toDate(i.pubDate),
      };
    });
}

export async function fetchWeWorkRemotely(): Promise<RawJob[]> {
  const feeds = [
    "https://weworkremotely.com/categories/remote-full-stack-programming-jobs.rss",
    "https://weworkremotely.com/categories/remote-front-end-programming-jobs.rss",
    "https://weworkremotely.com/categories/remote-back-end-programming-jobs.rss",
  ];
  const out = new Map<string, RawJob>();
  const results = await Promise.allSettled(feeds.map((f) => getText(f)));
  const errors: string[] = [];
  for (const r of results) {
    if (r.status === "rejected") {
      errors.push(String(r.reason?.message || r.reason));
      continue;
    }
    for (const job of parseWwrRss(r.value)) out.set(job.externalId, job);
  }
  if (!out.size && errors.length) throw new Error(errors[0]);
  return [...out.values()];
}
