import { agentConfig as cfg } from "@/agent.config";
import { AIUnavailableError, aiStatus, anyAIConfigured, resetAI } from "./ai";
import { screenJobs, templateEmail, writeApplicationEmail, type ScreenResult } from "./ai/prompts";
import { jobs, purgeDate, runs } from "./db";
import { extractEmails, pickApplyEmail, validateAiEmail } from "./emails";
import { applyRules } from "./filters";
import { sendMail } from "./mailer";
import { getProfile, senderEmail } from "./settings";
import { fetchAllSources } from "./sources";
import { normalizeKey, sha1, truncate } from "./text";
import type { JobDoc, Profile, RawJob, RunLog } from "./types";

const DAY = 86_400_000;

function makeDeadline(seconds = cfg.runBudgetSeconds) {
  const end = Date.now() + seconds * 1000;
  return { left: () => end - Date.now(), passed: () => Date.now() > end };
}
type Deadline = ReturnType<typeof makeDeadline>;

/* ------------------------------------------------------------------ */
/* Full run: fetch → rules → AI screening → drafts                      */
/* ------------------------------------------------------------------ */

export async function runHunt(trigger: RunLog["trigger"]): Promise<RunLog> {
  resetAI();
  const deadline = makeDeadline();
  const log: RunLog = {
    trigger,
    startedAt: new Date(),
    fetched: 0,
    newJobs: 0,
    passedRules: 0,
    scored: 0,
    matchedWithEmail: 0,
    matchedLinkOnly: 0,
    drafted: 0,
    aiProvider: null,
    stoppedEarly: false,
    sourceErrors: [],
    notes: [],
  };

  try {
    const fetched = await fetchAllSources();
    log.fetched = fetched.jobs.length;
    log.sourceErrors = fetched.errors;
    log.notes.push(
      "Found: " +
        Object.entries(fetched.counts)
          .map(([k, v]) => `${k} ${v}`)
          .join(", "),
    );
    const ingest = await ingestJobs(fetched.jobs);
    log.newJobs = ingest.inserted;
    log.passedRules = ingest.passed;

    const profile = await getProfile();
    if (!profile.cvText.trim()) {
      log.notes.push("Upload your CV on the Settings page: jobs wait in the queue until the AI can compare them with it.");
    } else {
      const s = await scoreStage(profile, deadline);
      log.scored = s.scored;
      log.matchedWithEmail = s.withEmail;
      log.matchedLinkOnly = s.linkOnly;
      log.aiProvider = s.provider;
      if (s.note) log.notes.push(s.note);

      if (!deadline.passed()) {
        const d = await draftStage(profile, deadline);
        log.drafted = d.drafted;
        if (d.note) log.notes.push(d.note);
      }
    }
    log.stoppedEarly = deadline.passed();
    if (log.stoppedEarly) log.notes.push("Ran out of time; the rest continues on the next run.");
  } catch (e) {
    log.notes.push(`Run error: ${(e as Error).message}`);
  } finally {
    log.finishedAt = new Date();
    await (await runs()).insertOne({ ...log }).catch(() => {});
  }
  return log;
}

/* ------------------------------------------------------------------ */
/* Ingest                                                               */
/* ------------------------------------------------------------------ */

export function jobId(raw: Pick<RawJob, "source" | "externalId">): string {
  return sha1(`${raw.source}:${raw.externalId}`);
}

export function dedupeKeyOf(raw: Pick<RawJob, "company" | "title">): string {
  return `${normalizeKey(raw.company)}|${normalizeKey(raw.title)}`;
}

export async function ingestJobs(raws: RawJob[]): Promise<{ inserted: number; passed: number }> {
  if (!raws.length) return { inserted: 0, passed: 0 };
  const col = await jobs();
  const ids = raws.map(jobId);
  const existing = new Set((await col.find({ _id: { $in: ids } }, { projection: { _id: 1 } }).toArray()).map((d) => d._id));

  const fresh = raws
    .filter((r, i) => !existing.has(ids[i]))
    // When the same job is also on a free platform, keep that copy and not the reseller's.
    .sort((a, b) => Number(!!a.reseller) - Number(!!b.reseller));
  const keys = [...new Set(fresh.map(dedupeKeyOf))];
  const recentKeys = new Set(
    (
      await col
        .find({ dedupeKey: { $in: keys }, createdAt: { $gte: new Date(Date.now() - 30 * DAY) } }, { projection: { dedupeKey: 1 } })
        .toArray()
    ).map((d) => d.dedupeKey),
  );

  const now = new Date();
  const docs: JobDoc[] = [];
  const seenInBatch = new Set<string>();
  let passed = 0;

  for (const raw of fresh) {
    const _id = jobId(raw);
    if (docs.some((d) => d._id === _id)) continue;
    const dedupeKey = dedupeKeyOf(raw);
    const emailCandidates = extractEmails(raw.description, raw.descriptionHtml);
    const base: JobDoc = {
      _id,
      source: raw.source,
      externalId: raw.externalId,
      title: truncate(raw.title, 200),
      company: truncate(raw.company, 120),
      location: truncate(raw.location, 200),
      remote: raw.remote,
      url: raw.url,
      reseller: !!raw.reseller,
      description: truncate(raw.description, 9000),
      postedAt: raw.postedAt,
      dedupeKey,
      status: "pending",
      emailCandidates,
      applyEmail: pickApplyEmail(raw.description, emailCandidates),
      createdAt: now,
      updatedAt: now,
    };

    if (recentKeys.has(dedupeKey) || seenInBatch.has(dedupeKey)) {
      docs.push({ ...base, status: "duplicate", reason: "Same company and title already found", description: "", purgeAt: purgeDate() });
      continue;
    }
    seenInBatch.add(dedupeKey);

    const rule = applyRules(raw, cfg, now);
    if (!rule.pass) {
      docs.push({
        ...base,
        status: "filtered",
        reason: rule.reason,
        ruleMinYears: rule.ruleMinYears,
        description: truncate(raw.description, 3000),
        purgeAt: purgeDate(),
      });
    } else {
      passed++;
      docs.push({ ...base, ruleMinYears: rule.ruleMinYears });
    }
  }

  if (docs.length) await col.insertMany(docs, { ordered: false }).catch((e) => {
    // Duplicate key errors can happen if two runs overlap; everything else is real.
    if (!/E11000/.test(String(e?.message))) throw e;
  });
  return { inserted: docs.length, passed };
}

/* ------------------------------------------------------------------ */
/* AI screening                                                         */
/* ------------------------------------------------------------------ */

export function decide(
  job: Pick<JobDoc, "ruleMinYears" | "emailCandidates" | "applyEmail" | "description">,
  r: ScreenResult | null,
): Pick<JobDoc, "status" | "reason" | "minYears" | "fit" | "applyEmail"> {
  const maxY = cfg.maxYearsExperience;
  const applyEmail =
    validateAiEmail(r?.applyEmail, job.emailCandidates) ?? job.applyEmail ?? pickApplyEmail(job.description, job.emailCandidates);

  if (!r) {
    // No AI: rules only.
    const y = job.ruleMinYears ?? null;
    if (y != null && y > maxY) return { status: "rejected", reason: `Asks for ${y}+ years`, minYears: y, fit: null, applyEmail };
    return { status: applyEmail ? "needs_draft" : "link", reason: "Passed the rules (AI not available)", minYears: y, fit: null, applyEmail };
  }

  const years = r.minYearsRequired === undefined ? (job.ruleMinYears ?? null) : r.minYearsRequired;
  const fit = Number.isFinite(Number(r.fit)) ? Math.max(0, Math.min(100, Math.round(Number(r.fit)))) : null;
  const why = (r.reason || "").slice(0, 160);
  const reject = (reason: string) => ({ status: "rejected" as const, reason, minYears: years, fit, applyEmail });

  if (r.stackMatch === false) return reject(`Not a JS/TS web role. ${why}`);
  if (r.locationOk === false) return reject(`Location doesn't work. ${why}`);
  if (years != null && years > maxY) return reject(`Needs ${years}+ years. ${why}`);
  if (/senior/i.test(r.seniority || "")) return reject(`Senior role. ${why}`);
  if (fit != null && fit < cfg.ai.minFitScore) return reject(`Low fit (${fit}). ${why}`);

  return { status: applyEmail ? "needs_draft" : "link", reason: why, minYears: years, fit, applyEmail };
}

async function scoreStage(profile: Profile, deadline: Deadline) {
  const col = await jobs();
  const pending = await col
    .find({ status: "pending" })
    .sort({ createdAt: 1 })
    .limit(cfg.ai.maxScorePerRun)
    .toArray();
  let scored = 0,
    withEmail = 0,
    linkOnly = 0;
  let provider: string | null = null;
  let note = "";
  let aiDown = !anyAIConfigured();
  if (aiDown) note = "No AI key set (ANTHROPIC_API_KEY or GEMINI_API_KEY): used rules only.";

  for (let i = 0; i < pending.length; i += cfg.ai.scoreBatchSize) {
    if (deadline.left() < 45_000) break;
    const batch = pending.slice(i, i + cfg.ai.scoreBatchSize);
    let results: ScreenResult[] | null = null;

    if (!aiDown) {
      try {
        const out = await screenJobs(batch, profile);
        results = out.results;
        provider = out.provider;
      } catch (e) {
        if (e instanceof AIUnavailableError) {
          aiDown = true;
          note = `AI unavailable, used rules only: ${e.message.slice(0, 220)}`;
        } else {
          note = `AI answer couldn't be read for one batch; it will be retried. (${(e as Error).message})`;
          results = [];
        }
      }
    }

    const now = new Date();
    for (const job of batch) {
      const r = results ? results.find((x) => String(x.id) === job._id) || null : null;
      if (results && !r && (job.screenAttempts || 0) < 1) {
        // The AI skipped this one: try once more next run, then fall back to rules.
        await col.updateOne({ _id: job._id }, { $inc: { screenAttempts: 1 } });
        continue;
      }
      const d = decide(job, r);
      const junk = d.status === "rejected";
      await col.updateOne(
        { _id: job._id },
        {
          $set: { ...d, aiProvider: r ? provider : null, updatedAt: now, purgeAt: junk ? purgeDate() : null },
        },
      );
      scored++;
      if (d.status === "needs_draft") withEmail++;
      if (d.status === "link") linkOnly++;
    }
  }
  return { scored, withEmail, linkOnly, provider, note };
}

/* ------------------------------------------------------------------ */
/* Drafting                                                             */
/* ------------------------------------------------------------------ */

/** Returns why this address shouldn't get another email right now, or null. */
export async function addressConflict(email: string, exceptId?: string): Promise<string | null> {
  const col = await jobs();
  const since = new Date(Date.now() - cfg.sending.sameAddressCooldownDays * DAY);
  const other = await col.findOne({
    applyEmail: email,
    _id: { $ne: exceptId ?? "" },
    $or: [{ status: { $in: ["draft", "approved"] } }, { status: "sent", sentAt: { $gte: since } }],
  });
  if (!other) return null;
  return other.status === "sent"
    ? `You already emailed ${email} on ${other.sentAt?.toDateString()} (${other.title})`
    : `${email} already has a draft waiting (${other.title})`;
}

export async function draftFor(job: JobDoc, profile: Profile): Promise<{ subject: string; body: string; provider: string }> {
  try {
    return await writeApplicationEmail(job, profile, senderEmail());
  } catch {
    // AI down or unreadable answer: still give the user something to edit.
    return { ...templateEmail(job, profile, senderEmail()), provider: "template" };
  }
}

async function draftStage(profile: Profile, deadline: Deadline) {
  const col = await jobs();
  const queue = await col.find({ status: "needs_draft" }).sort({ fit: -1, createdAt: 1 }).limit(cfg.ai.maxDraftsPerRun).toArray();
  let drafted = 0;
  let note = "";
  for (const job of queue) {
    if (deadline.left() < 25_000) break;
    const conflict = await addressConflict(job.applyEmail!, job._id);
    if (conflict) {
      await col.updateOne({ _id: job._id }, { $set: { status: "skipped", reason: conflict, updatedAt: new Date() } });
      continue;
    }
    const d = await draftFor(job, profile);
    if (d.provider === "template") note = "Some drafts used the plain template because the AI was unavailable.";
    await col.updateOne(
      { _id: job._id },
      { $set: { status: "draft", draft: { to: job.applyEmail!, subject: d.subject, body: d.body }, updatedAt: new Date() } },
    );
    drafted++;
  }
  return { drafted, note };
}

/* ------------------------------------------------------------------ */
/* Sending                                                              */
/* ------------------------------------------------------------------ */

export async function sentInLast24h(): Promise<number> {
  return (await jobs()).countDocuments({ status: "sent", sentAt: { $gte: new Date(Date.now() - DAY) } });
}

export async function sendJob(id: string): Promise<{ ok: boolean; message: string }> {
  const col = await jobs();
  const job = await col.findOne({ _id: id });
  if (!job || !job.draft) return { ok: false, message: "Draft not found." };
  if (!["draft", "approved", "failed"].includes(job.status)) return { ok: false, message: "This job is not waiting to be sent." };

  if ((await sentInLast24h()) >= cfg.sending.dailyCap) {
    return { ok: false, message: `Daily limit of ${cfg.sending.dailyCap} emails reached. It stays approved; send it tomorrow.` };
  }
  const to = job.draft.to.trim().toLowerCase();
  const since = new Date(Date.now() - cfg.sending.sameAddressCooldownDays * DAY);
  const already = await col.findOne({ _id: { $ne: id }, applyEmail: to, status: "sent", sentAt: { $gte: since } });
  if (already) {
    const reason = `Already emailed ${to} on ${already.sentAt?.toDateString()} (${already.title})`;
    await col.updateOne({ _id: id }, { $set: { status: "skipped", reason, updatedAt: new Date() } });
    return { ok: false, message: reason };
  }

  try {
    const { messageId } = await sendMail({ to, subject: job.draft.subject, body: job.draft.body, attachCv: true });
    await col.updateOne(
      { _id: id },
      { $set: { status: "sent", sentAt: new Date(), messageId, applyEmail: to, sendError: null, updatedAt: new Date() } },
    );
    return { ok: true, message: `Sent to ${to}` };
  } catch (e) {
    const msg = (e as Error).message.slice(0, 300);
    await col.updateOne({ _id: id }, { $set: { status: "failed", sendError: msg, updatedAt: new Date() } });
    return { ok: false, message: msg };
  }
}

export async function sendAllApproved(): Promise<{ sent: number; failed: number; messages: string[] }> {
  const deadline = makeDeadline();
  const col = await jobs();
  const queue = await col.find({ status: "approved" }).sort({ approvedAt: 1 }).limit(cfg.sending.dailyCap).toArray();
  let sent = 0,
    failed = 0;
  const messages: string[] = [];
  for (const job of queue) {
    if (deadline.left() < 20_000) {
      messages.push("Stopped to stay within the time limit; press Send again for the rest.");
      break;
    }
    const r = await sendJob(job._id);
    if (r.ok) sent++;
    else {
      failed++;
      messages.push(`${job.title} (${job.company}): ${r.message}`);
      if (/Daily limit/.test(r.message)) break;
    }
    await new Promise((res) => setTimeout(res, cfg.sending.gapBetweenEmailsMs));
  }
  return { sent, failed, messages };
}

export async function sendFollowUpFor(id: string, subject: string, body: string): Promise<{ ok: boolean; message: string }> {
  const col = await jobs();
  const job = await col.findOne({ _id: id });
  if (!job || job.status !== "sent" || !job.applyEmail) return { ok: false, message: "Not a sent application." };
  if (job.followUpSentAt) return { ok: false, message: "Follow-up already sent." };
  try {
    await sendMail({ to: job.applyEmail, subject, body, attachCv: false, inReplyTo: job.messageId });
    await col.updateOne({ _id: id }, { $set: { followUpSentAt: new Date(), followUp: { subject, body }, updatedAt: new Date() } });
    return { ok: true, message: "Follow-up sent." };
  } catch (e) {
    return { ok: false, message: (e as Error).message.slice(0, 300) };
  }
}

export function aiInfo() {
  return aiStatus();
}
