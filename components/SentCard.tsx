"use client";

import { useActionState } from "react";
import { markReplied, prepareFollowUp, sendFollowUp, type ActionResult } from "@/lib/actions";
import { ago, type JobView } from "@/lib/view";
import { Submit } from "./Submit";

export function SentCard({ job, followUpAfterDays }: { job: JobView; followUpAfterDays: number }) {
  const [state, action, pending] = useActionState<ActionResult | null, FormData>(sendFollowUp, null);
  const daysSince = job.sentAt ? (Date.now() - new Date(job.sentAt).getTime()) / 86_400_000 : 0;
  const followUpDue = job.status === "sent" && !job.replied && !job.followUpSentAt && daysSince >= followUpAfterDays;

  return (
    <div className="card">
      <h3>
        <a href={job.url} target="_blank" rel="noreferrer">
          {job.title}
        </a>
      </h3>
      <div className="meta">
        <span>{job.company}</span>
        {job.status === "sent" ? (
          <span>
            Emailed {job.applyEmail} {ago(job.sentAt)}
          </span>
        ) : (
          <span>Applied through the link {ago(job.appliedAt)}</span>
        )}
        {job.followUpSentAt && <span>Followed up {ago(job.followUpSentAt)}</span>}
      </div>
      <div className="actions">
        <form action={markReplied}>
          <input type="hidden" name="id" value={job.id} />
          <input type="hidden" name="replied" value={job.replied ? "0" : "1"} />
          <Submit className={job.replied ? "good" : ""}>{job.replied ? "They replied ✓" : "Mark as replied"}</Submit>
        </form>
        {job.status === "sent" && !job.followUp && !job.followUpSentAt && !job.replied && (
          <form action={prepareFollowUp}>
            <input type="hidden" name="id" value={job.id} />
            <Submit pendingText="Writing…">{followUpDue ? "Write follow-up (due)" : "Write follow-up"}</Submit>
          </form>
        )}
      </div>

      {job.followUp && !job.followUpSentAt && (
        <form action={action}>
          <input type="hidden" name="id" value={job.id} />
          <label>Follow-up subject</label>
          <input type="text" name="subject" defaultValue={job.followUp.subject} />
          <label>Follow-up (sent as a reply in the same email thread, no attachment)</label>
          <textarea name="body" className="short" defaultValue={job.followUp.body} />
          <div className="actions">
            <button className="primary" disabled={pending}>
              {pending ? "Sending…" : "Send follow-up"}
            </button>
            {state && <span className={`msg ${state.ok ? "ok" : "err"}`}>{state.message}</span>}
          </div>
        </form>
      )}
    </div>
  );
}
