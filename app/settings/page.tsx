import { agentConfig } from "@/agent.config";
import { DbError } from "@/components/DbError";
import { Header } from "@/components/Header";
import { RunNow } from "@/components/RunButtons";
import { CvUpload, ProfileForm } from "@/components/SettingsForms";
import { runs } from "@/lib/db";
import { mailConfigured } from "@/lib/mailer";
import { getProfile, senderEmail } from "@/lib/settings";
import type { RunLog } from "@/lib/types";
import { ago } from "@/lib/view";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

function Check({ on, optional, children }: { on: boolean; optional?: boolean; children: React.ReactNode }) {
  return (
    <div className="check">
      <span className={`dot ${on ? "on" : optional ? "opt" : "off"}`} />
      <div>{children}</div>
    </div>
  );
}

export default async function SettingsPage() {
  let profile: Awaited<ReturnType<typeof getProfile>>;
  let recentRuns: RunLog[];
  try {
    [profile, recentRuns] = await Promise.all([getProfile(), (await runs()).find({}).sort({ startedAt: -1 }).limit(10).toArray()]);
  } catch (e) {
    return <DbError message={(e as Error).message} />;
  }
  const env = process.env;
  const hasClaude = !!env.ANTHROPIC_API_KEY;
  const hasGemini = !!env.GEMINI_API_KEY;

  return (
    <>
      <Header active="settings" counts={{}} />
      <main className="wrap">
        <h1>Settings</h1>
        <p className="sub">The agent searches once a day (about 8:30–9:30 AM Pakistan time). You can also run it from here.</p>

        <div className="bar">
          <RunNow />
        </div>

        <div className="card">
          <h3>Setup checklist</h3>
          <Check on>Database connected</Check>
          <Check on={!!env.CRON_SECRET}>
            Daily search scheduled (<code>CRON_SECRET</code>)
          </Check>
          <Check on={mailConfigured()}>
            Email sending {mailConfigured() ? `from ${senderEmail()}` : "(add GMAIL_USER and GMAIL_APP_PASSWORD)"}
          </Check>
          <Check on={hasClaude || hasGemini}>
            AI: {hasClaude ? "Claude API key set (tried first)" : "no Claude API key"}
            {" · "}
            {hasGemini ? "Gemini key set" + (hasClaude ? " (backup)" : "") : "no Gemini key"}
            {!hasClaude && !hasGemini && " (without one, jobs are matched by rules and emails use a fixed template)"}
          </Check>
          <Check on={!!profile.cvFileName}>CV uploaded</Check>
          <Check on={!!profile.cvText}>CV text available for the AI</Check>
          <Check on={!!profile.fullName}>Name filled in</Check>
          <Check on={!!env.RAPIDAPI_KEY} optional>
            Onsite jobs in Lahore / Islamabad / Rawalpindi via Google Jobs (<code>RAPIDAPI_KEY</code>, optional)
          </Check>
          <Check on={!!env.JOOBLE_API_KEY} optional>
            Jooble (<code>JOOBLE_API_KEY</code>, optional)
          </Check>
        </div>

        <CvUpload fileName={profile.cvFileName} updatedAt={profile.cvUpdatedAt ? new Date(profile.cvUpdatedAt).toISOString() : null} />
        <ProfileForm
          profile={{ ...profile, cvUpdatedAt: profile.cvUpdatedAt ? new Date(profile.cvUpdatedAt).toISOString() : null }}
        />

        <div className="card">
          <h3>What it searches for</h3>
          <p className="small">
            Change these in <code>agent.config.ts</code> and push; Vercel redeploys automatically.
          </p>
          <ul className="small">
            <li>Roles: {agentConfig.roleKeywords.join(", ")} (plus developer/engineer titles naming React, Node, etc.)</li>
            <li>Experience: {agentConfig.maxYearsExperience} years or less; senior/lead titles skipped</li>
            <li>Onsite cities: {agentConfig.onsiteCities.join(", ")}; remote jobs open to Pakistan / worldwide / Asia</li>
            <li>
              Sending: at most {agentConfig.sending.dailyCap} emails a day; the same address is never emailed twice within{" "}
              {agentConfig.sending.sameAddressCooldownDays} days
            </li>
          </ul>
        </div>

        <h2>Recent runs</h2>
        {recentRuns.length === 0 ? (
          <div className="empty">No runs yet.</div>
        ) : (
          <table className="list">
            <thead>
              <tr>
                <th>When</th>
                <th>Found</th>
                <th>New</th>
                <th>Passed rules</th>
                <th>Matched</th>
                <th>Drafts</th>
                <th>Notes</th>
              </tr>
            </thead>
            <tbody>
              {recentRuns.map((r) => (
                <tr key={String(r.startedAt.getTime())}>
                  <td className="small">
                    {ago(r.startedAt.toISOString())}
                    <br />
                    {r.trigger}
                    {r.aiProvider ? ` · ${r.aiProvider}` : ""}
                  </td>
                  <td>{r.fetched}</td>
                  <td>{r.newJobs}</td>
                  <td>{r.passedRules}</td>
                  <td>
                    {r.matchedWithEmail} email
                    <br />
                    {r.matchedLinkOnly} link
                  </td>
                  <td>{r.drafted}</td>
                  <td className="small">
                    {[...r.notes, ...r.sourceErrors.map((e) => `⚠ ${e}`)].map((n, i) => (
                      <div key={i}>{n}</div>
                    ))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </main>
    </>
  );
}
