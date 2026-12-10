import { agentConfig } from "@/agent.config";
import { ApproveAll, RunNow, SendApprovedButton } from "@/components/RunButtons";
import { DbError } from "@/components/DbError";
import { DraftCard } from "@/components/DraftCard";
import { Header, type Tab } from "@/components/Header";
import { LinkCard } from "@/components/LinkCard";
import { SentCard } from "@/components/SentCard";
import { Submit } from "@/components/Submit";
import { restoreJob } from "@/lib/actions";
import { jobs, runs } from "@/lib/db";
import { sentInLast24h } from "@/lib/pipeline";
import type { JobDoc, JobStatus, RunLog } from "@/lib/types";
import { ago, toView } from "@/lib/view";

export const dynamic = "force-dynamic";
// Server Actions on this page (find jobs, send) can take a few minutes.
export const maxDuration = 300;

const STATUS_ORDER: Record<string, number> = { failed: 0, approved: 1, draft: 2 };

export default async function Home({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const { tab: tabParam } = await searchParams;
  const tab: Tab = (["review", "link", "sent", "other"] as const).includes(tabParam as never) ? (tabParam as Tab) : "review";

  let counts: Record<string, number>;
  let sentToday: number;
  let lastRun: RunLog | null;
  try {
    const col = await jobs();
    const agg = await col.aggregate<{ _id: JobStatus; n: number }>([{ $group: { _id: "$status", n: { $sum: 1 } } }]).toArray();
    counts = Object.fromEntries(agg.map((a) => [a._id, a.n]));
    sentToday = await sentInLast24h();
    lastRun = await (await runs()).findOne({}, { sort: { startedAt: -1 } });
  } catch (e) {
    return <DbError message={(e as Error).message} />;
  }

  const c = (...s: JobStatus[]) => s.reduce((t, k) => t + (counts[k] || 0), 0);
  const tabCounts = {
    review: c("draft", "approved", "failed"),
    link: c("link"),
    sent: c("sent", "applied"),
  };
  const remainingToday = Math.max(0, agentConfig.sending.dailyCap - sentToday);

  return (
    <>
      <Header active={tab} counts={tabCounts} />
      <main className="wrap">
        <div className="stats">
          <div className="stat">
            <b>{c("draft", "failed")}</b>
            <span>Drafts to review</span>
          </div>
          <div className="stat">
            <b>{c("approved")}</b>
            <span>Approved, not sent</span>
          </div>
          <div className="stat">
            <b>
              {sentToday}/{agentConfig.sending.dailyCap}
            </b>
            <span>Sent in last 24 h</span>
          </div>
          <div className="stat">
            <b>{c("sent", "applied")}</b>
            <span>Applied in total</span>
          </div>
          <div className="stat">
            <b>{c("pending", "needs_draft")}</b>
            <span>Waiting for AI</span>
          </div>
          <div className="stat">
            <b>{lastRun ? ago(lastRun.startedAt.toISOString()) : "never"}</b>
            <span>Last search</span>
          </div>
        </div>

        {tab === "review" && <ReviewTab remainingToday={remainingToday} approved={c("approved")} drafts={c("draft")} />}
        {tab === "link" && <LinkTab />}
        {tab === "sent" && <SentTab />}
        {tab === "other" && <OtherTab />}
      </main>
    </>
  );
}

async function ReviewTab({ remainingToday, approved, drafts }: { remainingToday: number; approved: number; drafts: number }) {
  const list = await (await jobs())
    .find({ status: { $in: ["draft", "approved", "failed"] } })
    .sort({ fit: -1, createdAt: -1 })
    .limit(100)
    .toArray();
  list.sort((a, b) => (STATUS_ORDER[a.status] ?? 9) - (STATUS_ORDER[b.status] ?? 9));

  return (
    <>
      <div className="bar">
        <RunNow />
        <span className="grow" />
        {drafts > 1 && <ApproveAll drafts={drafts} />}
        <SendApprovedButton approved={approved} remainingToday={remainingToday} />
      </div>
      {list.length === 0 ? (
        <div className="empty">
          No emails to review yet. The agent searches every morning; press <b>Find jobs now</b> to run it immediately.
          <br />
          Jobs without an email address are in <a href="/?tab=link">Apply via link</a>.
        </div>
      ) : (
        list.map((j) => <DraftCard key={j._id} job={toView(j)} />)
      )}
    </>
  );
}

async function LinkTab() {
  const list = await (await jobs()).find({ status: "link" }).sort({ fit: -1, createdAt: -1 }).limit(100).toArray();
  return (
    <>
      <p className="sub">
        Good matches that don&apos;t list an email. Open the posting, paste the AI cover letter into the form, then mark it
        applied.
      </p>
      {list.length === 0 ? (
        <div className="empty">Nothing here right now.</div>
      ) : (
        list.map((j) => <LinkCard key={j._id} job={toView(j)} />)
      )}
    </>
  );
}

async function SentTab() {
  const list = await (await jobs())
    .find({ status: { $in: ["sent", "applied"] } })
    .sort({ updatedAt: -1 })
    .limit(200)
    .toArray();
  return list.length === 0 ? (
    <div className="empty">No applications yet.</div>
  ) : (
    <>
      {list.map((j) => (
        <SentCard key={j._id} job={toView(j)} followUpAfterDays={agentConfig.sending.followUpAfterDays} />
      ))}
    </>
  );
}

async function OtherTab() {
  const col = await jobs();
  const [rejected, skipped, filtered] = await Promise.all([
    col.find({ status: "rejected" }).sort({ updatedAt: -1 }).limit(80).toArray(),
    col.find({ status: "skipped" }).sort({ updatedAt: -1 }).limit(40).toArray(),
    col.find({ status: "filtered" }).sort({ createdAt: -1 }).limit(80).toArray(),
  ]);
  return (
    <>
      <p className="sub">
        Jobs the agent decided against, and why. If one is actually a good fit, press Restore. Old entries are deleted
        after 45 days.
      </p>
      <OtherTable title="Checked by AI, not a fit" rows={rejected} />
      <OtherTable title="Skipped" rows={skipped} />
      <OtherTable title="Removed by the quick rules (latest 80)" rows={filtered} />
    </>
  );
}

function OtherTable({ title, rows }: { title: string; rows: JobDoc[] }) {
  if (!rows.length) return null;
  return (
    <>
      <h2>{title}</h2>
      <table className="list">
        <thead>
          <tr>
            <th>Job</th>
            <th>Why</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {rows.map((j) => (
            <tr key={j._id}>
              <td>
                <a href={j.url} target="_blank" rel="noreferrer">
                  {j.title}
                </a>
                <div className="small">
                  {j.company} · {j.location}
                </div>
              </td>
              <td className="small">{j.reason}</td>
              <td>
                <form action={restoreJob}>
                  <input type="hidden" name="id" value={j._id} />
                  <Submit pendingText="…">Restore</Submit>
                </form>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
