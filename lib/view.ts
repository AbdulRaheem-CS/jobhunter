import { SOURCE_LABELS } from "./labels";
import type { JobDoc } from "./types";

/** Plain, serializable job data for client components. */
export interface JobView {
  id: string;
  title: string;
  company: string;
  location: string;
  remote: boolean | null;
  url: string;
  reseller: boolean;
  source: string;
  description: string;
  status: string;
  reason: string;
  fit: number | null;
  minYears: number | null;
  applyEmail: string;
  emailCandidates: string[];
  draft: { to: string; subject: string; body: string } | null;
  coverLetter: string;
  postedAt: string | null;
  sentAt: string | null;
  sendError: string;
  replied: boolean;
  followUp: { subject: string; body: string } | null;
  followUpSentAt: string | null;
  appliedAt: string | null;
  aiProvider: string;
}

export function toView(j: JobDoc): JobView {
  return {
    id: j._id,
    title: j.title,
    company: j.company,
    location: j.location,
    remote: j.remote,
    url: j.url,
    reseller: !!j.reseller,
    source: SOURCE_LABELS[j.source] || j.source,
    description: j.description || "",
    status: j.status,
    reason: j.reason || "",
    fit: j.fit ?? null,
    minYears: j.minYears ?? j.ruleMinYears ?? null,
    applyEmail: j.applyEmail || "",
    emailCandidates: j.emailCandidates || [],
    draft: j.draft || null,
    coverLetter: j.coverLetter || "",
    postedAt: j.postedAt ? new Date(j.postedAt).toISOString() : null,
    sentAt: j.sentAt ? new Date(j.sentAt).toISOString() : null,
    sendError: j.sendError || "",
    replied: !!j.replied,
    followUp: j.followUp || null,
    followUpSentAt: j.followUpSentAt ? new Date(j.followUpSentAt).toISOString() : null,
    appliedAt: j.appliedAt ? new Date(j.appliedAt).toISOString() : null,
    aiProvider: j.aiProvider || "",
  };
}

export function ago(iso: string | null): string {
  if (!iso) return "";
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  return `${days} days ago`;
}
