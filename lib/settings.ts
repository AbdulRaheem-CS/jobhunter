import { Binary } from "mongodb";
import { settingsCollection } from "./db";
import type { Profile } from "./types";

interface ProfileDoc extends Profile {
  _id: "profile";
}
interface CvDoc {
  _id: "cv";
  fileName: string;
  mimeType: string;
  data: Binary;
  updatedAt: Date;
}

export const EMPTY_PROFILE: Profile = {
  fullName: "",
  phone: "",
  city: "",
  headline: "",
  yearsExperience: "",
  skills: "",
  linkedin: "",
  github: "",
  portfolio: "",
  notes: "",
  cvText: "",
  cvFileName: null,
  cvUpdatedAt: null,
};

export async function getProfile(): Promise<Profile> {
  const doc = await (await settingsCollection<ProfileDoc>()).findOne({ _id: "profile" });
  if (!doc) return { ...EMPTY_PROFILE };
  const { _id, ...rest } = doc;
  void _id;
  return { ...EMPTY_PROFILE, ...rest };
}

export async function saveProfile(p: Partial<Profile>): Promise<void> {
  await (await settingsCollection<ProfileDoc>()).updateOne({ _id: "profile" }, { $set: p }, { upsert: true });
}

export async function saveCv(fileName: string, mimeType: string, bytes: Uint8Array, text: string): Promise<void> {
  await (await settingsCollection<CvDoc>()).updateOne(
      { _id: "cv" },
      { $set: { fileName, mimeType, data: new Binary(bytes), updatedAt: new Date() } },
      { upsert: true },
    );
  await saveProfile({ cvFileName: fileName, cvUpdatedAt: new Date(), cvText: text });
}

export async function getCv(): Promise<{ fileName: string; mimeType: string; content: Buffer } | null> {
  const doc = await (await settingsCollection<CvDoc>()).findOne({ _id: "cv" });
  if (!doc) return null;
  return { fileName: doc.fileName, mimeType: doc.mimeType, content: Buffer.from(doc.data.buffer) };
}

/** The address applications are sent from. */
export function senderEmail(): string {
  return process.env.GMAIL_USER || process.env.SMTP_USER || "";
}

/** Extracts readable text from an uploaded CV (PDF or plain text). */
export async function extractCvText(bytes: Uint8Array, mimeType: string, fileName: string): Promise<string> {
  if (mimeType === "application/pdf" || fileName.toLowerCase().endsWith(".pdf")) {
    const { extractText, getDocumentProxy } = await import("unpdf");
    const pdf = await getDocumentProxy(new Uint8Array(bytes));
    const { text } = await extractText(pdf, { mergePages: true });
    return (Array.isArray(text) ? text.join("\n") : text).replace(/[ \t]+/g, " ").trim();
  }
  if (mimeType.startsWith("text/") || /\.(txt|md)$/i.test(fileName)) {
    return new TextDecoder().decode(bytes).trim();
  }
  return ""; // .docx etc.: the user pastes the text instead
}
