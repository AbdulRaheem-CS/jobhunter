import { ago, type JobView } from "@/lib/view";

export function JobHeader({ job }: { job: JobView }) {
  const where = job.remote === true ? "Remote" : job.remote === false ? "Onsite / hybrid" : "";
  return (
    <>
      <h3>
        <a href={job.url} target="_blank" rel="noreferrer">
          {job.title}
        </a>
      </h3>
      <div className="meta">
        <span>{job.company || "Unknown company"}</span>
        <span>{[where, job.location].filter(Boolean).join(" · ")}</span>
        {job.postedAt && <span>Posted {ago(job.postedAt)}</span>}
        <span>
          via{" "}
          <a href={job.url} target="_blank" rel="noreferrer">
            {job.source}
          </a>
        </span>
      </div>
      <div className="chips">
        {job.reseller && <span className="chip warn">Reseller listing: find the original post</span>}
        {job.fit != null && (
          <span className={`chip ${job.fit >= 75 ? "good" : job.fit >= 55 ? "" : "warn"}`}>Fit {job.fit}/100</span>
        )}
        <span className="chip">{job.minYears == null ? "Experience not stated" : `Asks ${job.minYears}+ yrs`}</span>
        {job.aiProvider && <span className="chip">Checked by {job.aiProvider === "claude" ? "Claude" : "Gemini"}</span>}
      </div>
      {job.reason && <p className="reason">{job.reason}</p>}
      <details>
        <summary>Job description</summary>
        <div className="desc">{job.description || "No description saved."}</div>
      </details>
    </>
  );
}
