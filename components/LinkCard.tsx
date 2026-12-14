"use client";

import { useState, useTransition } from "react";
import { coverLetter, markApplied, restoreJob, skipJob } from "@/lib/actions";
import type { JobView } from "@/lib/view";
import { JobHeader } from "./JobMeta";
import { Submit } from "./Submit";

export function LinkCard({ job }: { job: JobView }) {
  const [letter, setLetter] = useState(job.coverLetter);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const [pending, start] = useTransition();
  const search = encodeURIComponent(`${job.title} ${job.company}`.trim());

  function generate() {
    setError("");
    start(async () => {
      const r = await coverLetter(job.id);
      if (r.ok) setLetter(r.message);
      else setError(r.message);
    });
  }

  async function copy() {
    await navigator.clipboard.writeText(letter);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  return (
    <div className="card">
      <JobHeader job={job} />
      <div className="actions">
        {job.reseller ? (
          <>
            <a className="btn primary" href={`https://www.google.com/search?q=${search}`} target="_blank" rel="noreferrer">
              Find original
            </a>
            <a
              className="btn"
              href={`https://www.linkedin.com/jobs/search/?keywords=${search}&location=Pakistan`}
              target="_blank"
              rel="noreferrer"
            >
              Search LinkedIn
            </a>
            <a className="btn" href={job.url} target="_blank" rel="noreferrer">
              Open reseller page
            </a>
          </>
        ) : (
          <a className="btn primary" href={job.url} target="_blank" rel="noreferrer">
            Open &amp; apply
          </a>
        )}
        <button onClick={generate} disabled={pending}>
          {pending ? "Writing…" : letter ? "Rewrite cover letter" : "Write cover letter"}
        </button>
        <form action={markApplied}>
          <input type="hidden" name="id" value={job.id} />
          <Submit className="good">I applied</Submit>
        </form>
        <form action={skipJob}>
          <input type="hidden" name="id" value={job.id} />
          <Submit className="ghost danger">Skip</Submit>
        </form>
      </div>
      {error && <p className="msg err">{error}</p>}
      {letter && (
        <>
          <label>Cover letter to paste into the application form</label>
          <textarea value={letter} onChange={(e) => setLetter(e.target.value)} />
          <div className="actions">
            <button onClick={copy}>{copied ? "Copied" : "Copy"}</button>
          </div>
        </>
      )}
      <details>
        <summary>Found an email for this job? Turn it into an email application</summary>
        <form action={restoreJob} className="actions">
          <input type="hidden" name="id" value={job.id} />
          <input type="email" name="email" placeholder="hr@company.com" required style={{ maxWidth: 280 }} />
          <Submit>Draft email</Submit>
        </form>
      </details>
    </div>
  );
}
