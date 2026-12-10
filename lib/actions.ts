"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { writeCoverLetter, writeFollowUp } from "./ai/prompts";
import { createSessionToken, passwordMatches, SESSION_COOKIE, SESSION_DAYS, verifySessionToken } from "./auth";
import { jobs, purgeDate } from "./db";
import { addressConflict, draftFor, runHunt, sendAllApproved, sendFollowUpFor, sendJob } from "./pipeline";import { extractCvText, getProfile, saveCv, saveProfile, senderEmail } from "./settings";
import type { Profile } from "./types";

export interface ActionResult {
  ok: boolean;
  message: string;
}

async function requireSession() {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!(await verifySessionToken(token))) redirect("/login");
}

function refresh() {
  revalidatePath("/", "layout");
}

/* ---------------- Login ---------------- */

export async function login(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  const pw = String(form.get("password") || "");
  if (!process.env.DASHBOARD_PASSWORD) return { ok: false, message: "DASHBOARD_PASSWORD is not set on the server." };
  if (!(await passwordMatches(pw))) return { ok: false, message: "Wrong password." };
  (await cookies()).set(SESSION_COOKIE, await createSessionToken(), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_DAYS * 86_400,
  });
  redirect("/");
}

export async function logout() {
  (await cookies()).delete(SESSION_COOKIE);
  redirect("/login");
}

/* ---------------- Drafts ---------------- */

function readDraft(form: FormData) {
  return {
    to: String(form.get("to") || "").trim().toLowerCase(),
    subject: String(form.get("subject") || "").trim(),
    body: String(form.get("body") || "").trim(),
  };
}

function validDraft(d: { to: string; subject: string; body: string }): string | null {
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.to)) return "The To address doesn't look like an email.";
  if (!d.subject) return "Subject is empty.";
  if (d.body.length < 40) return "The email body is too short.";
  return null;
}

/** One action for every button on a draft card; the clicked button's `intent` decides. */
export async function draftCardAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  await requireSession();
  const id = String(form.get("id"));
  const intent = String(form.get("intent") || "save");
  const col = await jobs();
  const draft = readDraft(form);
  const now = new Date();

  if (intent === "unapprove") {
    await col.updateOne({ _id: id, status: "approved" }, { $set: { status: "draft", updatedAt: now } });
    refresh();
    return { ok: true, message: "Moved back to drafts." };
  }
  if (intent === "skip") {
    await col.updateOne({ _id: id }, { $set: { status: "skipped", reason: "Skipped by you", updatedAt: now, purgeAt: purgeDate() } });
    refresh();
    return { ok: true, message: "Skipped." };
  }
  if (intent === "regenerate") {
    const job = await col.findOne({ _id: id });
    if (!job) return { ok: false, message: "Job not found." };
    const d = await draftFor(job, await getProfile());
    await col.updateOne(
      { _id: id },
      { $set: { status: "draft", draft: { to: draft.to || job.applyEmail || "", subject: d.subject, body: d.body }, updatedAt: now } },
    );
    refresh();
    return { ok: true, message: d.provider === "template" ? "AI unavailable: used the template." : "Rewritten." };
  }

  const bad = validDraft(draft);
  if (bad) return { ok: false, message: bad };
  await col.updateOne({ _id: id }, { $set: { draft, applyEmail: draft.to, updatedAt: now } });

  if (intent === "approve") {
    await col.updateOne(
      { _id: id, status: { $in: ["draft", "failed"] } },
      { $set: { status: "approved", approvedAt: now, updatedAt: now } },
    );
    refresh();
    return { ok: true, message: "Approved. It goes out when you press “Send approved”." };
  }
  if (intent === "send") {
    const r = await sendJob(id);
    refresh();
    return r;
  }
  refresh();
  return { ok: true, message: "Saved." };
}

export async function sendApproved(_prev: ActionResult | null): Promise<ActionResult> {
  await requireSession();
  const r = await sendAllApproved();
  refresh();
  const msg = `Sent ${r.sent}${r.failed ? `, ${r.failed} not sent` : ""}.` + (r.messages.length ? " " + r.messages.join(" · ") : "");
  return { ok: r.failed === 0, message: msg };
}

export async function approveAllDrafts(): Promise<void> {
  await requireSession();
  await (await jobs()).updateMany(
    { status: "draft", "draft.to": { $exists: true } },
    { $set: { status: "approved", approvedAt: new Date(), updatedAt: new Date() } },
  );
  refresh();
}

/* ---------------- Status changes ---------------- */

export async function skipJob(form: FormData): Promise<void> {
  await requireSession();
  await (await jobs()).updateOne(
    { _id: String(form.get("id")) },
    { $set: { status: "skipped", reason: "Skipped by you", updatedAt: new Date(), purgeAt: purgeDate() } },
  );
  refresh();
}

export async function markApplied(form: FormData): Promise<void> {
  await requireSession();
  await (await jobs()).updateOne(
    { _id: String(form.get("id")) },
    { $set: { status: "applied", appliedAt: new Date(), updatedAt: new Date(), purgeAt: null } },
  );
  refresh();
}

export async function markReplied(form: FormData): Promise<void> {
  await requireSession();
  const replied = form.get("replied") === "1";
  await (await jobs()).updateOne({ _id: String(form.get("id")) }, { $set: { replied, updatedAt: new Date() } });
  refresh();
}

/** Brings a filtered/rejected/skipped job back: drafted now if it has an email, else into "Apply via link". */
export async function restoreJob(form: FormData): Promise<void> {
  await requireSession();
  const col = await jobs();
  const job = await col.findOne({ _id: String(form.get("id")) });
  if (!job) return;
  const email = (String(form.get("email") || "").trim().toLowerCase() || job.applyEmail || "").trim();
  if (email) {
    const conflict = await addressConflict(email, job._id);
    const d = await draftFor(job, await getProfile());
    await col.updateOne(
      { _id: job._id },
      {
        $set: {
          status: "draft",
          applyEmail: email,
          draft: { to: email, subject: d.subject, body: d.body },
          reason: conflict ? `Note: ${conflict}` : "Restored by you",
          purgeAt: null,
          updatedAt: new Date(),
        },
      },
    );
  } else {
    await col.updateOne(
      { _id: job._id },
      { $set: { status: "link", reason: "Restored by you", purgeAt: null, updatedAt: new Date() } },
    );
  }
  refresh();
}

/* ---------------- Writing helpers ---------------- */

export async function coverLetter(id: string): Promise<ActionResult> {
  await requireSession();
  const col = await jobs();
  const job = await col.findOne({ _id: id });
  if (!job) return { ok: false, message: "Job not found." };
  try {
    const text = await writeCoverLetter(job, await getProfile(), senderEmail());
    await col.updateOne({ _id: id }, { $set: { coverLetter: text, updatedAt: new Date() } });
    refresh();
    return { ok: true, message: text };
  } catch (e) {
    return { ok: false, message: `AI unavailable: ${(e as Error).message.slice(0, 200)}` };
  }
}

export async function prepareFollowUp(form: FormData): Promise<void> {
  await requireSession();
  const col = await jobs();
  const job = await col.findOne({ _id: String(form.get("id")) });
  if (!job) return;
  const f = await writeFollowUp(job, await getProfile());
  await col.updateOne({ _id: job._id }, { $set: { followUp: f, updatedAt: new Date() } });
  refresh();
}

export async function sendFollowUp(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  await requireSession();
  const r = await sendFollowUpFor(String(form.get("id")), String(form.get("subject") || ""), String(form.get("body") || ""));
  refresh();
  return r;
}

/* ---------------- Runs ---------------- */

export async function runNow(_prev: ActionResult | null): Promise<ActionResult> {
  await requireSession();
  const log = await runHunt("manual");
  refresh();
  const parts = [
    `Fetched ${log.fetched} jobs, ${log.newJobs} new, ${log.passedRules} passed the quick rules.`,
    `AI checked ${log.scored}: ${log.matchedWithEmail} with an email, ${log.matchedLinkOnly} apply-by-link.`,
    `${log.drafted} drafts written.`,
    ...log.notes,
    ...log.sourceErrors.map((e) => `Source problem: ${e}`),
  ];
  return { ok: true, message: parts.join("\n") };
}

/* ---------------- Settings ---------------- */

const PROFILE_FIELDS: (keyof Profile)[] = [
  "fullName",
  "phone",
  "city",
  "headline",
  "yearsExperience",
  "skills",
  "linkedin",
  "github",
  "portfolio",
  "notes",
  "cvText",
];

export async function saveProfileAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  await requireSession();
  const update: Partial<Profile> = {};
  for (const f of PROFILE_FIELDS) {
    const v = form.get(f);
    if (typeof v === "string") (update as Record<string, string>)[f] = v.trim();
  }
  await saveProfile(update);
  refresh();
  return { ok: true, message: "Profile saved." };
}

export async function uploadCvAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  await requireSession();
  const file = form.get("cv");
  if (!(file instanceof File) || file.size === 0) return { ok: false, message: "Choose a file first." };
  if (file.size > 4 * 1024 * 1024) return { ok: false, message: "CV must be under 4 MB." };
  const okType = /\.(pdf|docx?|txt)$/i.test(file.name);
  if (!okType) return { ok: false, message: "Upload a PDF (best), DOC/DOCX or TXT file." };
  const bytes = new Uint8Array(await file.arrayBuffer());
  let text = "";
  try {
    text = await extractCvText(bytes, file.type, file.name);
  } catch {
    text = "";
  }
  await saveCv(file.name, file.type || "application/octet-stream", bytes, text);
  refresh();
  return {
    ok: true,
    message: text
      ? `CV uploaded (${Math.round(file.size / 1024)} KB). Its text was read; check it below.`
      : "CV uploaded. Its text couldn't be read automatically: paste your CV text in the box below so the AI can use it.",
  };
}
