/**
 * End-to-end run of the agent with fake job boards, a fake Claude (out of credits),
 * a fake Gemini, an in-memory database and a mail transport that sends nothing.
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { Binary } from "mongodb";
import { agentConfig } from "../agent.config";
import { __useTestCollections } from "../lib/db";
import { runHunt, sendJob, sendAllApproved } from "../lib/pipeline";
import { FakeCollection } from "./fake-mongo";

const jobsCol = new FakeCollection();
const runsCol = new FakeCollection();
const settingsCol = new FakeCollection();
const calls: Record<string, number> = {};
const realFetch = globalThis.fetch;
const today = new Date().toISOString();

const remotive = {
  jobs: [
    {
      id: 1,
      url: "https://remotive.com/1",
      title: "Junior MERN Stack Developer",
      company_name: "Alpha",
      candidate_required_location: "Worldwide",
      publication_date: today,
      description: "<p>React, Node.js, Express, MongoDB. 1-2 years of experience.</p><p>Send your CV to careers@alpha.dev</p>",
    },
    {
      id: 2,
      url: "https://remotive.com/2",
      title: "Senior Full Stack Engineer",
      company_name: "Big",
      candidate_required_location: "Worldwide",
      publication_date: today,
      description: "React and Node, 6+ years",
    },
    {
      id: 3,
      url: "https://remotive.com/3",
      title: "Full Stack Developer",
      company_name: "UsaCo",
      candidate_required_location: "USA Only",
      publication_date: today,
      description: "React and Node, 1 year",
    },
    {
      id: 4,
      url: "https://remotive.com/4",
      title: "MERN Developer",
      company_name: "Alpha",
      candidate_required_location: "Worldwide",
      publication_date: today,
      description: "Next.js and Node. Email your resume to careers@alpha.dev",
    },
  ],
};
const remoteok = [
  { legal: "terms" },
  {
    id: 99,
    position: "Junior MERN Stack Developer",
    company: "Alpha",
    location: "Worldwide",
    epoch: Math.floor(Date.now() / 1000),
    url: "https://remoteok.com/99",
    description: "Same job posted twice. React Node.",
  },
];
const himalayas = {
  jobs: [
    {
      title: "React Developer",
      companyName: "Himco",
      locationRestrictions: ["Pakistan"],
      seniority: ["Entry-level", "Mid-level"],
      description: "<p>React, Next.js and TypeScript. 2+ years of experience.</p>",
      pubDate: Math.floor(Date.now() / 1000),
      applicationLink: "https://himalayas.app/companies/himco/jobs/react-developer",
      guid: "https://himalayas.app/companies/himco/jobs/react-developer",
    },
  ],
};
const jobicy = {
  jobs: [
    {
      id: 7,
      url: "https://jobicy.com/jobs/7",
      jobTitle: "Full Stack Developer",
      companyName: "Beta",
      jobGeo: "Anywhere",
      jobLevel: "Midweight",
      jobDescription: "<p>React, Node. 3 years of experience required. Apply: send CV to jobs@beta.io</p>",
      pubDate: today,
    },
  ],
};
const wwr = `<?xml version="1.0"?><rss version="2.0"><channel>
<item><title>Gamma: Full-Stack Developer</title><region>Anywhere in the World</region>
<link>https://weworkremotely.com/remote-jobs/gamma</link><guid>https://weworkremotely.com/remote-jobs/gamma</guid>
<pubDate>${new Date().toUTCString()}</pubDate>
<description>&lt;p&gt;Node, React, Postgres, Kubernetes, Go. Send your resume to hiring@gamma.com&lt;/p&gt;</description></item>
</channel></rss>`;

/** What the fake Gemini "decides" for each title. */
const verdicts: Record<string, object> = {
  "Junior MERN Stack Developer": { minYearsRequired: 1, seniority: "junior", stackMatch: true, locationOk: true, fit: 86, reason: "Strong MERN match" },
  "MERN Developer": { minYearsRequired: null, seniority: "junior", stackMatch: true, locationOk: true, fit: 78, reason: "Good match" },
  "React Developer": { minYearsRequired: 2, seniority: "junior", stackMatch: true, locationOk: true, fit: 72, reason: "React and Next.js match" },
  "Full Stack Developer": { minYearsRequired: 3, seniority: "mid", stackMatch: true, locationOk: true, fit: 70, reason: "Needs 3 years" },
  "Full-Stack Developer": { minYearsRequired: 1, seniority: "junior", stackMatch: true, locationOk: true, fit: 40, reason: "Heavy Go/Kubernetes" },
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

before(async () => {
  process.env.ANTHROPIC_API_KEY = "test-claude";
  process.env.GEMINI_API_KEY = "test-gemini";
  process.env.GEMINI_MIN_GAP_MS = "0";
  process.env.MAIL_TRANSPORT = "json";
  process.env.GMAIL_USER = "me@gmail.com";
  delete process.env.RAPIDAPI_KEY;
  delete process.env.JOOBLE_API_KEY;

  __useTestCollections({ jobs: jobsCol, runs: runsCol, settings: settingsCol });
  await settingsCol.insertOne({
    _id: "profile",
    fullName: "Test User",
    headline: "MERN Stack Developer",
    phone: "+92 300 0000000",
    skills: "React, Node.js, Express, MongoDB",
    yearsExperience: "1.5 years",
    cvText: "Test User. MERN developer, 1.5 years. Built an e-commerce app with React, Node, MongoDB.",
    cvFileName: "Test-User-CV.pdf",
  });
  await settingsCol.insertOne({
    _id: "cv",
    fileName: "Test-User-CV.pdf",
    mimeType: "application/pdf",
    data: new Binary(Buffer.from("%PDF-1.4 fake")),
    updatedAt: new Date(),
  });

  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    const host = new URL(url).host;
    calls[host] = (calls[host] || 0) + 1;
    if (host === "remotive.com") return json(remotive);
    if (host === "remoteok.com") return json(remoteok);
    if (host === "jobicy.com") return json(jobicy);
    if (host === "himalayas.app") return json(himalayas);
    if (host === "weworkremotely.com") return new Response(wwr, { status: 200 });
    if (host === "api.anthropic.com") {
      return json({ type: "error", error: { type: "invalid_request_error", message: "Your credit balance is too low to access the Anthropic API." } }, 400);
    }
    if (host === "generativelanguage.googleapis.com") {
      const body = JSON.parse(String(init?.body));
      const system: string = body.systemInstruction.parts[0].text;
      const user: string = body.contents[0].parts[0].text;
      let answer: string;
      if (system.startsWith("You screen job postings")) {
        const blocks = [...user.matchAll(/### id: (\w+)\nTitle: (.+)/g)];
        answer = JSON.stringify({
          results: blocks.map(([, id, title]) => ({ id, applyEmail: null, ...(verdicts[title.trim()] || { stackMatch: false, reason: "?" }) })),
        });
      } else {
        const title = /Title: (.+)/.exec(user)?.[1] ?? "the role";
        answer = JSON.stringify({
          subject: `Application for ${title} – Test User`,
          body: `Dear Hiring Team,\n\nI'd like to apply for ${title}. I built an e-commerce app with React, Node and MongoDB. My CV is attached.\n\nBest regards,\n\nTest User`,
        });
      }
      return json({ candidates: [{ content: { parts: [{ text: answer }] } }] });
    }
    throw new Error(`Unexpected fetch in test: ${url}`);
  }) as typeof fetch;
});

after(() => {
  globalThis.fetch = realFetch;
  __useTestCollections(null);
});

const byTitle = (title: string, company?: string) =>
  jobsCol.docs.find((d) => d.title === title && (!company || d.company === company))!;

test("a full run finds, filters, screens (Claude → Gemini fallback) and drafts", async () => {
  const log = await runHunt("manual");

  assert.equal(log.sourceErrors.length, 0, log.sourceErrors.join("; "));
  assert.equal(log.fetched, 8); // 4 Remotive + 1 each from Remote OK, Jobicy, Himalayas, WWR (repeats across queries merged)
  assert.equal(log.aiProvider, "gemini", "falls back to Gemini when Claude has no credits");
  assert.ok(calls["api.anthropic.com"] >= 1, "Claude is tried first");

  assert.equal(byTitle("Senior Full Stack Engineer").status, "filtered");
  assert.equal(byTitle("Full Stack Developer", "UsaCo").status, "filtered");
  assert.equal(jobsCol.docs.filter((d) => d.status === "duplicate").length, 1);

  const alpha = byTitle("Junior MERN Stack Developer", "Alpha");
  assert.equal(alpha.source, "remotive");
  assert.equal(alpha.status, "draft");
  assert.equal(alpha.applyEmail, "careers@alpha.dev");
  assert.equal(alpha.draft.to, "careers@alpha.dev");
  assert.match(alpha.draft.subject, /Junior MERN Stack Developer/);

  // Second Alpha role with the same inbox is held back instead of double-emailing.
  const alpha2 = byTitle("MERN Developer", "Alpha");
  assert.equal(alpha2.status, "skipped");
  assert.match(alpha2.reason, /already has a draft/);

  assert.equal(byTitle("React Developer").status, "link");
  assert.match(byTitle("Full Stack Developer", "Beta").reason, /Needs 3\+ years/);
  assert.match(byTitle("Full-Stack Developer", "Gamma").reason, /Low fit/);

  assert.equal(log.drafted, 1);
  assert.equal(runsCol.docs.length, 1);
});

test("a second run doesn't duplicate anything", async () => {
  const before = jobsCol.docs.length;
  const log = await runHunt("manual");
  assert.equal(log.newJobs, 0);
  assert.equal(jobsCol.docs.length, before);
});

test("sending attaches the CV, then the cooldown and daily cap hold", async () => {
  const alpha = byTitle("Junior MERN Stack Developer", "Alpha");
  const r = await sendJob(alpha._id);
  assert.ok(r.ok, r.message);
  assert.equal(alpha.status, "sent");
  assert.ok(alpha.sentAt instanceof Date);

  // Another draft to the same address within 30 days is refused.
  await jobsCol.insertOne({
    ...structuredClone(alpha),
    _id: "manual-1",
    title: "Another Alpha role",
    status: "approved",
    sentAt: null,
    approvedAt: new Date(),
  });
  const again = await sendJob("manual-1");
  assert.equal(again.ok, false);
  assert.match(again.message, /Already emailed careers@alpha.dev/);

  // Daily cap
  const cap = agentConfig.sending.dailyCap;
  agentConfig.sending.dailyCap = 1;
  await jobsCol.insertOne({
    ...structuredClone(alpha),
    _id: "manual-2",
    applyEmail: "other@x.io",
    draft: { to: "other@x.io", subject: "Hi", body: "x".repeat(60) },
    status: "approved",
    sentAt: null,
    approvedAt: new Date(),
  });
  agentConfig.sending.gapBetweenEmailsMs = 0;
  const batch = await sendAllApproved();
  assert.equal(batch.sent, 0);
  assert.match(batch.messages.join(" "), /Daily limit/);
  agentConfig.sending.dailyCap = cap;
  const later = await sendAllApproved();
  assert.equal(later.sent, 1);
});

test("the email really carries the CV attachment", async () => {
  const { sendMail } = await import("../lib/mailer");
  const r = await sendMail({ to: "hr@x.io", subject: "Application", body: "Hello", attachCv: true });
  const msg = JSON.parse(r.raw || "{}");
  assert.equal(msg.to?.[0]?.address ?? msg.to?.[0], "hr@x.io");
  assert.equal(msg.attachments?.[0]?.filename, "Test-User-CV.pdf");
  assert.match(JSON.stringify(msg.from), /Test User/);
});
