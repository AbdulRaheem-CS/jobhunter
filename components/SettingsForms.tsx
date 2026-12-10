"use client";

import { useActionState } from "react";
import { saveProfileAction, uploadCvAction, type ActionResult } from "@/lib/actions";
import type { Profile } from "@/lib/types";

type P = Omit<Profile, "cvUpdatedAt"> & { cvUpdatedAt: string | null };

export function CvUpload({ fileName, updatedAt }: { fileName: string | null; updatedAt: string | null }) {
  const [state, action, pending] = useActionState<ActionResult | null, FormData>(uploadCvAction, null);
  return (
    <form action={action} className="card">
      <h3>Your CV</h3>
      <p className="small">
        {fileName
          ? `Current file: ${fileName}${updatedAt ? ` (uploaded ${new Date(updatedAt).toLocaleDateString()})` : ""}. It is attached to every application email.`
          : "No CV yet. Upload a PDF: it is attached to every email and the AI reads it to match jobs."}
      </p>
      <div className="actions">
        <input type="file" name="cv" accept=".pdf,.doc,.docx,.txt" required />
        <button className="primary" disabled={pending}>
          {pending ? "Uploading…" : fileName ? "Replace CV" : "Upload CV"}
        </button>
        {state && <span className={`msg ${state.ok ? "ok" : "err"}`}>{state.message}</span>}
      </div>
    </form>
  );
}

export function ProfileForm({ profile }: { profile: P }) {
  const [state, action, pending] = useActionState<ActionResult | null, FormData>(saveProfileAction, null);
  const field = (name: keyof P, label: string, placeholder = "", type = "text") => (
    <div>
      <label htmlFor={name}>{label}</label>
      <input id={name} type={type} name={name} defaultValue={String(profile[name] ?? "")} placeholder={placeholder} />
    </div>
  );
  return (
    <form action={action} className="card">
      <h3>About you</h3>
      <p className="small">Used in every email signature and given to the AI together with your CV.</p>
      <div className="row">
        {field("fullName", "Full name", "Ali Khan")}
        {field("headline", "Headline", "MERN Stack Developer")}
        {field("phone", "Phone / WhatsApp", "+92 3xx xxxxxxx")}
        {field("city", "City", "Lahore")}
        {field("yearsExperience", "Experience", "1.5 years")}
        {field("skills", "Main skills", "React, Next.js, Node.js, Express, MongoDB, TypeScript")}
        {field("linkedin", "LinkedIn URL", "https://linkedin.com/in/…", "url")}
        {field("github", "GitHub URL", "https://github.com/…", "url")}
        {field("portfolio", "Portfolio URL", "https://…", "url")}
        {field("notes", "Anything else for the AI", "Available immediately; open to relocation to Islamabad")}
      </div>
      <label htmlFor="cvText">CV text the AI reads (fix it here if the PDF didn&apos;t read well)</label>
      <textarea id="cvText" name="cvText" className="mono" defaultValue={profile.cvText} />
      <div className="actions">
        <button className="primary" disabled={pending}>
          {pending ? "Saving…" : "Save"}
        </button>
        {state && <span className={`msg ${state.ok ? "ok" : "err"}`}>{state.message}</span>}
      </div>
    </form>
  );
}
