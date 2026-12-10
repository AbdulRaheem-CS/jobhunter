import nodemailer, { type Transporter } from "nodemailer";
import { getCv, getProfile, senderEmail } from "./settings";

let transporter: Transporter | null = null;

export function mailConfigured(): boolean {
  return !!(
    process.env.MAIL_TRANSPORT === "json" ||
    (process.env.GMAIL_USER && process.env.GMAIL_APP_PASSWORD) ||
    (process.env.SMTP_HOST && process.env.SMTP_USER)
  );
}

function getTransporter(): Transporter {
  if (transporter) return transporter;
  if (process.env.MAIL_TRANSPORT === "json") {
    // Test mode: builds the message but sends nothing.
    transporter = nodemailer.createTransport({ jsonTransport: true });
  } else if (process.env.SMTP_HOST) {
    const port = Number(process.env.SMTP_PORT || 465);
    transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port,
      secure: port === 465,
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
    });
  } else {
    // Gmail: needs 2-Step Verification + an App Password (not your normal password).
    transporter = nodemailer.createTransport({
      host: "smtp.gmail.com",
      port: 465,
      secure: true,
      auth: { user: process.env.GMAIL_USER, pass: (process.env.GMAIL_APP_PASSWORD || "").replace(/\s+/g, "") },
    });
  }
  return transporter;
}

export interface OutgoingMail {
  to: string;
  subject: string;
  body: string;
  attachCv: boolean;
  inReplyTo?: string | null;
}

export async function sendMail(mail: OutgoingMail): Promise<{ messageId: string; raw?: string }> {
  if (!mailConfigured()) throw new Error("Email is not set up: add GMAIL_USER and GMAIL_APP_PASSWORD in Vercel.");
  const profile = await getProfile();
  const from = senderEmail();
  const attachments = [];
  if (mail.attachCv) {
    const cv = await getCv();
    if (!cv) throw new Error("No CV uploaded yet. Upload it on the Settings page.");
    attachments.push({ filename: cv.fileName, content: cv.content, contentType: cv.mimeType });
  }
  const info = await getTransporter().sendMail({
    from: profile.fullName ? { name: profile.fullName, address: from } : from,
    to: mail.to,
    replyTo: from,
    subject: mail.subject,
    text: mail.body,
    attachments,
    ...(mail.inReplyTo ? { inReplyTo: mail.inReplyTo, references: [mail.inReplyTo] } : {}),
  });
  return { messageId: String(info.messageId || ""), raw: typeof info.message === "string" ? info.message : undefined };
}
