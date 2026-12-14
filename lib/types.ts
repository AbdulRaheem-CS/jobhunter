export type SourceName =
  | "remotive"
  | "remoteok"
  | "jobicy"
  | "himalayas"
  | "weworkremotely"
  | "jsearch"
  | "jooble";

/** A job as it comes out of a source, normalized. */
export interface RawJob {
  source: SourceName;
  externalId: string;
  title: string;
  company: string;
  /** Human-readable location / eligibility text. */
  location: string;
  /** true = remote, false = onsite/hybrid, null = unknown */
  remote: boolean | null;
  url: string;
  /** Plain text. */
  description: string;
  /** Raw HTML when the source gives HTML (used to find mailto: links). */
  descriptionHtml?: string;
  postedAt: Date | null;
  /** Experience the source itself states, in years (JSearch). */
  sourceMinYears?: number | null;
  /** Seniority label the source gives (Jobicy/Himalayas). */
  seniorityHint?: string | null;
  /** Only listed on a paid or reseller site: a lead to look up elsewhere, not a direct apply link. */
  reseller?: boolean;
}

export type JobStatus =
  | "filtered" // failed the quick rules
  | "duplicate" // same company + title already seen
  | "pending" // passed rules, waiting for AI
  | "rejected" // AI said not a fit
  | "needs_draft" // fit + has an email, waiting for a draft
  | "draft" // email drafted, waiting for your review
  | "approved" // you approved, waiting to be sent
  | "sent" // emailed
  | "failed" // sending failed
  | "link" // fit, but no email: apply through the link
  | "applied" // you applied through the link
  | "skipped"; // you skipped it (or it was skipped for a reason)

export interface EmailDraft {
  to: string;
  subject: string;
  body: string;
}

export interface JobDoc {
  _id: string;
  source: SourceName;
  externalId: string;
  title: string;
  company: string;
  location: string;
  remote: boolean | null;
  url: string;
  reseller?: boolean;
  description: string;
  postedAt: Date | null;
  dedupeKey: string;
  status: JobStatus;
  reason?: string;
  ruleMinYears?: number | null;
  minYears?: number | null;
  fit?: number | null;
  aiProvider?: string | null;
  screenAttempts?: number;
  emailCandidates: string[];
  applyEmail?: string | null;
  draft?: EmailDraft | null;
  coverLetter?: string | null;
  approvedAt?: Date | null;
  sentAt?: Date | null;
  messageId?: string | null;
  sendError?: string | null;
  replied?: boolean;
  followUp?: { subject: string; body: string } | null;
  followUpSentAt?: Date | null;
  appliedAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
  /** Set on junk (filtered/rejected/duplicate) so MongoDB deletes it after a while. */
  purgeAt?: Date | null;
}

export interface Profile {
  fullName: string;
  phone: string;
  city: string;
  headline: string;
  yearsExperience: string;
  skills: string;
  linkedin: string;
  github: string;
  portfolio: string;
  notes: string;
  cvText: string;
  cvFileName: string | null;
  cvUpdatedAt: Date | null;
}

export interface RunLog {
  trigger: "cron" | "manual";
  startedAt: Date;
  finishedAt?: Date;
  fetched: number;
  newJobs: number;
  passedRules: number;
  scored: number;
  matchedWithEmail: number;
  matchedLinkOnly: number;
  drafted: number;
  aiProvider: string | null;
  stoppedEarly: boolean;
  sourceErrors: string[];
  notes: string[];
}
