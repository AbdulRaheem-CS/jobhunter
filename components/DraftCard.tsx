"use client";

import { useActionState } from "react";
import { draftCardAction, type ActionResult } from "@/lib/actions";
import type { JobView } from "@/lib/view";
import { JobHeader } from "./JobMeta";

export function DraftCard({ job }: { job: JobView }) {
  const [state, action, pending] = useActionState<ActionResult | null, FormData>(draftCardAction, null);
  const approved = job.status === "approved";
  const failed = job.status === "failed";

  return (
    <div className={`card ${approved ? "approved" : ""} ${failed ? "failed" : ""}`}>
      <JobHeader job={job} />
      {approved && <div className="chips"><span className="chip good">Approved: waiting to send</span></div>}
      {failed && <p className="msg err">Sending failed: {job.sendError}</p>}

      <form action={action}>
        <input type="hidden" name="id" value={job.id} />
        <div className="row">
          <div>
            <label>To</label>
            <input type="email" name="to" defaultValue={job.draft?.to || job.applyEmail} required />
          </div>
          <div>
            <label>Subject</label>
            <input type="text" name="subject" defaultValue={job.draft?.subject} required />
          </div>
        </div>
        {job.emailCandidates.length > 1 && (
          <p className="small">Other addresses in the posting: {job.emailCandidates.filter((e) => e !== job.applyEmail).join(", ")}</p>
        )}
        <label>Email (your CV is attached automatically)</label>
        <textarea name="body" defaultValue={job.draft?.body} />

        <div className="actions">
          {approved ? (
            <button name="intent" value="unapprove" disabled={pending}>
              Move back to drafts
            </button>
          ) : (
            <button className="good" name="intent" value="approve" disabled={pending}>
              Approve
            </button>
          )}
          <button className="primary" name="intent" value="send" disabled={pending}>
            Send now
          </button>
          <button name="intent" value="save" disabled={pending}>
            Save edits
          </button>
          <button name="intent" value="regenerate" disabled={pending} title="Ask the AI to write it again">
            Rewrite
          </button>
          <button className="ghost danger" name="intent" value="skip" disabled={pending}>
            Skip job
          </button>
          {pending && <span className="small">Working…</span>}
          {state && !pending && <span className={`msg ${state.ok ? "ok" : "err"}`}>{state.message}</span>}
        </div>
      </form>
    </div>
  );
}
