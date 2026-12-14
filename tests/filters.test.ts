import { test } from "node:test";
import assert from "node:assert/strict";
import { agentConfig as cfg } from "../agent.config";
import { applyRules, extractMinYears, locationMatches, titleMatches } from "../lib/filters";
import { extractEmails, pickApplyEmail, validateAiEmail } from "../lib/emails";
import { parseWwrRss } from "../lib/sources/remote-boards";
import { mapJSearchJob } from "../lib/sources/pakistan";
import { decide } from "../lib/pipeline";
import { htmlToText } from "../lib/text";
import type { RawJob } from "../lib/types";

const job = (over: Partial<RawJob> = {}): RawJob => ({
  source: "remotive",
  externalId: "1",
  title: "Full Stack Developer",
  company: "Acme",
  location: "Worldwide",
  remote: true,
  url: "https://x.test/1",
  description: "We use React, Node.js, Express and MongoDB. 1-2 years of experience.",
  postedAt: new Date(),
  ...over,
});

test("experience: ranges, plus, minimum, words", () => {
  assert.equal(extractMinYears("1-2 years of experience"), 1);
  assert.equal(extractMinYears("2 - 3 years experience in MERN"), 2);
  assert.equal(extractMinYears("2 to 4 yrs of relevant experience"), 2);
  assert.equal(extractMinYears("3–5 years experience with React"), 3);
  assert.equal(extractMinYears("2+ years of professional experience"), 2);
  assert.equal(extractMinYears("Minimum of 4 years in web development"), 4);
  assert.equal(extractMinYears("at least two years of hands-on experience"), 2);
  assert.equal(extractMinYears("5+ years of software experience and 2+ years React experience"), 5);
  assert.equal(extractMinYears("Experience: 3 years"), 3);
  assert.equal(extractMinYears("Fresh graduates are welcome"), 0);
  assert.equal(extractMinYears("Great team, competitive salary"), null);
  assert.equal(extractMinYears("4+ yrs exp in MERN"), 4);
});

test("titles: matches and exclusions", () => {
  assert.ok(titleMatches("MERN Stack Developer", cfg).ok);
  assert.ok(titleMatches("Junior Full-Stack Engineer", cfg).ok);
  assert.ok(titleMatches("React Developer", cfg).ok);
  assert.ok(titleMatches("Software Engineer (Node.js)", cfg).ok);
  assert.ok(titleMatches("Website Developer", cfg).ok);
  assert.ok(titleMatches("JavaScript Developer", cfg).ok);
  assert.ok(titleMatches("Back End Developer", cfg).ok);
  assert.ok(titleMatches("Associate Software Engineer", cfg).ok);
  assert.equal(titleMatches("Senior Full Stack Developer", cfg).ok, false);
  assert.equal(titleMatches("Sr. MERN Developer", cfg).ok, false);
  assert.equal(titleMatches("Full Stack Developer (.NET)", cfg).ok, false);
  assert.equal(titleMatches("Full Stack Java Developer", cfg).ok, false);
  assert.equal(titleMatches("Full Stack PHP/Laravel Developer", cfg).ok, false);
  assert.equal(titleMatches("React Native Developer", cfg).ok, false);
  assert.equal(titleMatches("Tech Lead, Web", cfg).ok, false);
  assert.equal(titleMatches("Product Designer", cfg).ok, false);
  assert.equal(titleMatches("MERN Stack Intern", cfg).ok, false);
});

test("location: remote regions and onsite cities", () => {
  assert.ok(locationMatches(job({ location: "Worldwide" }), cfg).ok);
  assert.ok(locationMatches(job({ location: "Pakistan" }), cfg).ok);
  assert.ok(locationMatches(job({ location: "APAC" }), cfg).ok);
  assert.ok(locationMatches(job({ location: "" }), cfg).ok);
  assert.equal(locationMatches(job({ location: "USA Only" }), cfg).ok, false);
  assert.equal(locationMatches(job({ location: "Europe" }), cfg).ok, false);
  assert.ok(locationMatches(job({ remote: false, location: "Lahore, Punjab, Pakistan" }), cfg).ok);
  assert.ok(locationMatches(job({ remote: false, location: "Rawalpindi" }), cfg).ok);
  assert.equal(locationMatches(job({ remote: false, location: "Karachi, Pakistan" }), cfg).ok, false);
});

test("rules: whole job", () => {
  assert.ok(applyRules(job(), cfg).pass);
  assert.equal(applyRules(job({ description: "Python, Django and PostgreSQL. 1 year experience." }), cfg).pass, false);
  assert.equal(applyRules(job({ description: "React and Node. 5+ years of experience." }), cfg).pass, false);
  // 3 years is borderline: passes rules, the AI decides
  assert.ok(applyRules(job({ description: "React and Node. 3 years of experience." }), cfg).pass);
  const old = new Date(Date.now() - 40 * 86_400_000);
  assert.equal(applyRules(job({ postedAt: old }), cfg).pass, false);
  assert.equal(applyRules(job({ seniorityHint: "Senior" }), cfg).pass, false);
  assert.ok(applyRules(job({ seniorityHint: "Entry-level, Mid-level, Senior" }), cfg).pass);
  assert.equal(applyRules(job({ sourceMinYears: 6 }), cfg).pass, false);
});

test("emails: find the application inbox, ignore the rest", () => {
  const html =
    '<p>Interested candidates can send their CV to <a href="mailto:careers@acme.pk">careers@acme.pk</a>.</p><p>Privacy questions: privacy@acme.pk. Need help? support@acme.pk</p>';
  const text = htmlToText(html);
  const found = extractEmails(text, html);
  assert.deepEqual(found, ["careers@acme.pk"]);
  assert.equal(pickApplyEmail(text, found), "careers@acme.pk");

  const t2 = "Please share your resume at hiring.team@startup.io with the subject MERN.";
  assert.equal(pickApplyEmail(t2, extractEmails(t2)), "hiring.team@startup.io");

  const t3 = "Contact our office at info@company.com for business enquiries.";
  assert.equal(pickApplyEmail(t3, extractEmails(t3)), null);

  const t4 = "Send your CV to info@company.com";
  assert.equal(pickApplyEmail(t4, extractEmails(t4)), "info@company.com");

  assert.equal(validateAiEmail("CAREERS@acme.pk", ["careers@acme.pk"]), "careers@acme.pk");
  assert.equal(validateAiEmail("made-up@acme.pk", ["careers@acme.pk"]), null);
});

test("decide: AI result to status", () => {
  const base = { ruleMinYears: null, emailCandidates: ["jobs@a.com"], applyEmail: "jobs@a.com", description: "" };
  const ok = { id: "x", minYearsRequired: 2, seniority: "junior", stackMatch: true, locationOk: true, fit: 80, applyEmail: "jobs@a.com", reason: "Good" };
  assert.equal(decide(base, ok).status, "needs_draft");
  assert.equal(decide({ ...base, applyEmail: null, emailCandidates: [] }, { ...ok, applyEmail: null }).status, "link");
  assert.equal(decide(base, { ...ok, minYearsRequired: 3 }).status, "rejected");
  assert.equal(decide(base, { ...ok, stackMatch: false }).status, "rejected");
  assert.equal(decide(base, { ...ok, locationOk: false }).status, "rejected");
  assert.equal(decide(base, { ...ok, seniority: "senior" }).status, "rejected");
  assert.equal(decide(base, { ...ok, fit: 30 }).status, "rejected");
  // AI invents an address that isn't in the posting → ignored
  assert.equal(decide({ ...base, applyEmail: null, emailCandidates: [] }, { ...ok, applyEmail: "fake@a.com" }).status, "link");
  // no AI: rules only
  assert.equal(decide(base, null).status, "needs_draft");
  assert.equal(decide({ ...base, ruleMinYears: 3 }, null).status, "rejected");
});

test("We Work Remotely RSS parsing", () => {
  const xml = `<?xml version="1.0"?><rss version="2.0"><channel><title>WWR</title>
  <item><title>Acme Inc: Junior Full-Stack Developer</title><region>Anywhere in the World</region>
  <link>https://weworkremotely.com/remote-jobs/acme-junior</link><guid>https://weworkremotely.com/remote-jobs/acme-junior</guid>
  <pubDate>Tue, 08 Dec 2026 10:00:00 +0000</pubDate>
  <description>&lt;p&gt;React &amp;amp; Node. Email jobs@acme.com&lt;/p&gt;</description></item>
  </channel></rss>`;
  const [j] = parseWwrRss(xml);
  assert.equal(j.company, "Acme Inc");
  assert.equal(j.title, "Junior Full-Stack Developer");
  assert.equal(j.location, "Anywhere in the World");
  assert.match(j.description, /React & Node/);
  assert.ok(j.postedAt instanceof Date);
});

test("JSearch mapping", () => {
  const j = mapJSearchJob({
    job_id: "abc",
    job_title: "MERN Stack Developer",
    employer_name: "Soft Co",
    job_apply_link: "https://apply.test",
    job_apply_is_direct: true,
    job_description: "Node, React. Send CV to hr@softco.pk",
    job_is_remote: false,
    job_city: "Lahore",
    job_country: "PK",
    job_posted_at_datetime_utc: "2026-12-08T09:00:00.000Z",
    job_required_experience: { required_experience_in_months: 12 },
  });
  assert.ok(j);
  assert.equal(j.remote, false);
  assert.equal(j.location, "Lahore, PK");
  assert.equal(j.sourceMinYears, 1);
  assert.ok(applyRules(j, cfg).pass);
});

test("JSearch: prefers free platforms, marks reseller-only jobs as leads", () => {
  const base = { job_id: "x", job_title: "MERN Stack Developer", employer_name: "Soft Co" };
  // Paid / reseller only → a labelled lead, or dropped when leads are turned off
  const resold = { ...base, job_publisher: "JobLeads", job_apply_link: "https://www.jobleads.com/pk/job/1",
    apply_options: [{ publisher: "Jooble", apply_link: "https://pk.jooble.org/jdp/1" }] };
  assert.equal(mapJSearchJob(resold)?.reseller, true);
  assert.equal(mapJSearchJob(resold)?.url, "https://www.jobleads.com/pk/job/1");
  assert.equal(mapJSearchJob(resold, { ...cfg.sources.jsearch, includeResellerLeads: false }), null);
  assert.equal(mapJSearchJob({ ...base, job_publisher: "LinkedIn", job_apply_link: "https://pk.linkedin.com/jobs/view/1" })?.reseller, false);
  // LinkedIn option preferred over a reseller main link
  assert.equal(
    mapJSearchJob({ ...base, job_publisher: "JobLeads", job_apply_link: "https://www.jobleads.com/pk/job/1",
      apply_options: [{ publisher: "LinkedIn", apply_link: "https://pk.linkedin.com/jobs/view/1" }] })?.url,
    "https://pk.linkedin.com/jobs/view/1",
  );
  // Company's own careers page wins
  assert.equal(
    mapJSearchJob({ ...base, employer_website: "https://softco.pk", job_publisher: "Indeed",
      job_apply_link: "https://pk.indeed.com/viewjob?jk=1",
      apply_options: [{ publisher: "Soft Co Careers", apply_link: "https://careers.softco.pk/jobs/1" }] })?.url,
    "https://careers.softco.pk/jobs/1",
  );
  // Glassdoor by domain even when the publisher name is odd
  assert.equal(
    mapJSearchJob({ ...base, job_publisher: "GD", job_apply_link: "https://www.glassdoor.com/job-listing/1" })?.url,
    "https://www.glassdoor.com/job-listing/1",
  );
});
