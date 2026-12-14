/**
 * Finds the address a job posting asks you to send your CV to.
 * Only addresses that literally appear in the posting are ever used.
 */

const EMAIL_RE = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi;

/** Addresses that are never application inboxes. */
const BLOCKED_LOCAL = [
  "noreply",
  "no-reply",
  "donotreply",
  "do-not-reply",
  "privacy",
  "gdpr",
  "dpo",
  "legal",
  "accommodation",
  "accommodations",
  "accessibility",
  "unsubscribe",
  "abuse",
  "security",
  "press",
  "media",
  "invoice",
  "billing",
  "support",
  "sales",
  "marketing",
  "webmaster",
  "postmaster",
];

const BLOCKED_DOMAINS = ["example.com", "example.org", "email.com", "domain.com", "yourcompany.com", "sentry.io",
  // Job resellers: their own inboxes, never the employer's.
  "jobleads.com", "jooble.org", "jobrapido.com", "expertini.com", "bebee.com"];

const GOOD_LOCAL_HINTS = /(hr|career|careers|job|jobs|recruit|talent|hiring|cv|resume|apply|people|hire|work)/i;
const APPLY_CONTEXT =
  /(send|email|e-mail|mail|share|forward|submit|drop)\s+(us\s+)?(your\s+)?(updated\s+)?(cv|resume|résumé|application|profile|portfolio)|(cv|resume|résumé|application)s?\s+(to|at)\b|apply\s+(by|via|through)\s+(e-?mail)|interested\s+(candidates|applicants)|to\s+apply/i;

export function extractEmails(...texts: (string | null | undefined)[]): string[] {
  const found = new Set<string>();
  for (const t of texts) {
    if (!t) continue;
    for (const m of t.matchAll(EMAIL_RE)) {
      let e = m[0].toLowerCase().replace(/\.+$/, "");
      // strip trailing punctuation artifacts like "hr@x.com.)"
      e = e.replace(/[.,;:]+$/, "");
      if (isBlocked(e)) continue;
      found.add(e);
    }
  }
  return [...found];
}

export function isBlocked(email: string): boolean {
  const [local, domain] = email.toLowerCase().split("@");
  if (!local || !domain) return true;
  if (/\.(png|jpg|jpeg|gif|svg|webp)$/.test(domain)) return true;
  if (BLOCKED_DOMAINS.some((d) => domain === d || domain.endsWith("." + d))) return true;
  return BLOCKED_LOCAL.some((b) => local === b || local.startsWith(b + ".") || local.startsWith(b + "-") || local.startsWith(b + "_"));
}

/**
 * Picks the most likely application address from a posting, or null.
 * An address counts when it looks like a hiring inbox, or the text around it
 * asks you to send a CV/application.
 */
export function pickApplyEmail(text: string, candidates: string[]): string | null {
  if (!candidates.length) return null;
  const lower = text.toLowerCase();
  let best: { email: string; score: number } | null = null;
  for (const email of candidates) {
    let score = 0;
    const local = email.split("@")[0];
    if (GOOD_LOCAL_HINTS.test(local)) score += 2;
    let idx = lower.indexOf(email);
    while (idx !== -1) {
      const around = lower.slice(Math.max(0, idx - 160), idx + email.length + 40);
      if (APPLY_CONTEXT.test(around)) {
        score += 3;
        break;
      }
      idx = lower.indexOf(email, idx + 1);
    }
    if (!best || score > best.score) best = { email, score };
  }
  return best && best.score >= 2 ? best.email : null;
}

/** Accept an AI-suggested address only if it really appears in the posting. */
export function validateAiEmail(aiEmail: unknown, candidates: string[]): string | null {
  if (typeof aiEmail !== "string") return null;
  const e = aiEmail.trim().toLowerCase();
  return candidates.includes(e) ? e : null;
}
