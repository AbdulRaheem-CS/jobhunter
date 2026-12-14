# Job Hunter Agent

Every morning this agent searches job boards for **junior full-stack / MERN / website developer jobs (JavaScript & TypeScript, 2 years of experience or less)**, remote or onsite in **Lahore, Islamabad and Rawalpindi**. It checks each job with AI, writes a tailored application email for every posting that lists an email address, and **sends your CV only after you approve it** in a private dashboard.

Built with Next.js 16 + MongoDB, deployed on Vercel (free Hobby plan works).

```
 Vercel Cron (daily, ~8:30 AM PKT)
        │
        ▼
 1. Fetch      Remotive · Remote OK · Jobicy · Himalayas · We Work Remotely
               + optional Google Jobs (JSearch) and Jooble for onsite jobs in Pakistan
 2. Rules      title (full stack / MERN / web / React / Node…), not senior, JS/TS stack,
               open to Pakistan or in your cities, ≤ 21 days old, not obviously 4+ years
 3. AI check   Claude API first → Google Gemini if Claude fails → rules only if both fail
               reads your CV: years required, stack match, location, fit score, apply email
 4. Draft      tailored email per job that lists an address (only addresses that really
               appear in the posting are used)
        │
        ▼
 Dashboard  →  you edit / approve  →  "Send approved"  →  Gmail sends it with your CV attached
```

## What it does and doesn't do

- **Emails only where the posting gives an address.** Many remote jobs use application forms (Greenhouse, Lever, Workday…). Those go to the **Apply via link** tab, where the AI writes a cover letter you paste into the form, and you mark it applied.
- **It does not auto-apply on LinkedIn or Indeed.** Automating those sites breaks their terms and gets accounts banned. LinkedIn, Indeed, Glassdoor and Rozee postings still show up through Google Jobs if you add the optional JSearch key.
- **Nothing is sent without your approval**, at most 25 emails per day, and the same address is never emailed twice within 30 days.
- Applications go out from **your own Gmail**, so replies land in your inbox and the emails show in your Sent folder.

---

## Setup (about 30 minutes)

### 1. Put the code on GitHub
Create a **private** repository and push this folder to it:
```bash
git init && git add . && git commit -m "Job hunter agent"
git branch -M main
git remote add origin https://github.com/<you>/job-hunter-agent.git
git push -u origin main
```

### 2. Free MongoDB database (Atlas M0)
1. Sign up at **cloud.mongodb.com** and create a free **M0** cluster.
2. **Database Access** → add a user with a password.
3. **Network Access** → add `0.0.0.0/0` (Vercel has no fixed IP address).
4. **Connect → Drivers** → copy the connection string. That is your `MONGODB_URI` (put your password in it).

*(Alternatively, in Vercel → Storage / Marketplace, add the MongoDB Atlas integration and it fills `MONGODB_URI` for you.)*

### 3. Gmail App Password (for sending)
1. Google Account → Security → turn on **2-Step Verification**.
2. Open **myaccount.google.com/apppasswords**, create one named "Job Hunter".
3. Copy the 16-character password. That is `GMAIL_APP_PASSWORD`; your address is `GMAIL_USER`.

### 4. AI keys (Claude first, Gemini as backup)
- **Claude:** a Claude Pro subscription does **not** include API access. The API is billed separately: go to **console.anthropic.com**, add a small amount of credit under Billing, then create an API key → `ANTHROPIC_API_KEY`.
- **Gemini (free):** **aistudio.google.com/apikey** → create key → `GEMINI_API_KEY`.

Add both. The agent tries Claude on every call; if Claude has no credits or errors, it switches to Gemini automatically. With no key at all it still works with rules and a fixed email template.

### 5. Optional: onsite jobs in Lahore / Islamabad / Rawalpindi
The free remote boards are mostly remote jobs. For local onsite jobs, add:
- **JSearch** (Google for Jobs: LinkedIn, Indeed, Glassdoor, Rozee…): sign up on **rapidapi.com**, subscribe to JSearch's free Basic plan (200 requests/month), copy your key → `RAPIDAPI_KEY`. The default config uses 5 searches a day (about 150 a month).
- **Jooble:** request a key at **jooble.org/api/about** → `JOOBLE_API_KEY`. Turned off in `agent.config.ts` because its API currently blocks requests.

### 6. Deploy on Vercel
1. **vercel.com → Add New → Project →** import your GitHub repo.
2. Open **Environment Variables** and add everything from `.env.example`:

| Variable | Required | What it is |
|---|---|---|
| `MONGODB_URI` | yes | from step 2 |
| `DASHBOARD_PASSWORD` | yes | password you type to open the dashboard |
| `SESSION_SECRET` | yes | any random 32+ character string |
| `CRON_SECRET` | yes | another random string (Vercel uses it to call the daily search) |
| `GMAIL_USER`, `GMAIL_APP_PASSWORD` | yes | from step 3 |
| `ANTHROPIC_API_KEY` | recommended | Claude, tried first |
| `GEMINI_API_KEY` | recommended | free backup |
| `RAPIDAPI_KEY`, `JOOBLE_API_KEY` | optional | onsite jobs in Pakistan |

   Random strings: run `openssl rand -hex 32`, or type a long random sentence.
3. **Deploy.** The daily schedule in `vercel.json` is registered automatically (check under Project → Settings → Cron Jobs).

### 7. First run
1. Open your Vercel URL and log in with `DASHBOARD_PASSWORD`.
2. **Settings** → upload your **CV (PDF)**, fill in name, phone, links, then check the CV text box (that's what the AI reads).
3. Press **Find jobs now**. A run takes 1–4 minutes. The setup checklist on Settings turns green as things are configured.

---

## Daily use

| Tab | What to do |
|---|---|
| **Review emails** | Read each draft, edit if needed, then **Approve** (or **Send now**). Press **Send approved** to send the batch. **Rewrite** asks the AI for a new version. |
| **Apply via link** | Good matches without an email. **Write cover letter** → **Open & apply** → paste → **I applied**. If you find an HR email yourself, paste it in and it becomes an email draft. |
| **Applied** | Mark replies. After 6 days without one, **Write follow-up** drafts a short follow-up that is sent as a reply in the same email thread. |
| **Not a fit** | Everything the agent turned down and why. **Restore** brings a job back if it got it wrong. |

The agent runs by itself once a day. On the free Hobby plan Vercel starts it somewhere between 8:30 and 9:30 AM Pakistan time. Each run is limited to about 4 minutes; anything left over continues on the next run.

---

## Changing what it looks for

Edit **`agent.config.ts`**, commit and push; Vercel redeploys.

| Setting | Default |
|---|---|
| `maxYearsExperience` | `2` |
| `roleKeywords` | full stack, MERN, web developer, frontend, backend, software engineer… |
| `excludeTitleWords` | senior, lead, principal, staff, architect, manager… |
| `excludeStackWords` | .NET, Java, PHP, Python, WordPress, Shopify, React Native… |
| `allowInternships` | `false` |
| `onsiteCities` | lahore, islamabad, rawalpindi |
| `remoteAllowedRegions` | pakistan, worldwide, anywhere, asia, apac… |
| `ai.minFitScore` | `55` (0–100) |
| `sending.dailyCap` | `25` emails per 24 h |
| `sending.sameAddressCooldownDays` | `30` |
| `sources.jsearch.includeResellerLeads` | `true` (jobs found only on sites like JobLeads are kept, with a label) |
| `sources.jsearch.queries` | 5 searches for Lahore / Islamabad / Rawalpindi |

To change the daily time, edit the `schedule` in `vercel.json` (it is in UTC; `30 3 * * *` = 03:30 UTC = 08:30 PKT). The Hobby plan allows one run per day.

AI models can be changed with `CLAUDE_MODEL` (default `claude-haiku-5-5`) and `GEMINI_MODEL` (default `gemini-flash-latest`).

---

## Troubleshooting

All problems from a run are listed under **Settings → Recent runs**.

| Problem | Fix |
|---|---|
| "Can't reach the database" | Check `MONGODB_URI`, and that Atlas Network Access allows `0.0.0.0/0`. |
| Gmail: "Invalid login" / 535 | Use the App Password, not your normal password; 2-Step Verification must be on. |
| "Claude … credit balance is too low" | Add credit in console.anthropic.com. Until then Gemini is used automatically. |
| Gemini 429 / quota | The free tier has daily limits. Lower `ai.maxScorePerRun` / `ai.maxDraftsPerRun`, or add Claude credit. |
| A source shows an error | Job boards sometimes block or change; the others keep working. Turn one off in `agent.config.ts → sources`. |
| Too few jobs | Add the JSearch key; loosen `excludeTitleWords`; set `allowInternships: true`. |
| Too many poor matches | Raise `ai.minFitScore`; improve the CV text on Settings. |

---

## Running locally

```bash
npm install
cp .env.example .env.local   # fill it in
npm run dev                  # http://localhost:3000
npm test                     # filters, email detection, full pipeline with fake boards/AI/DB
```

Trigger the daily job by hand: `curl -H "Authorization: Bearer $CRON_SECRET" http://localhost:3000/api/cron/hunt`

## Project layout

```
agent.config.ts          search settings you edit
vercel.json              daily cron
proxy.ts                 password protection for every page
app/page.tsx             dashboard (review / link / applied / not a fit)
app/settings/page.tsx    CV, profile, setup checklist, run history
app/api/cron/hunt        endpoint Vercel Cron calls
lib/sources/             job boards
lib/filters.ts           quick rules (titles, years, location, stack)
lib/emails.ts            finds the application address in a posting
lib/ai/                  Claude → Gemini fallback, prompts
lib/pipeline.ts          fetch → rules → AI → drafts → sending limits
lib/mailer.ts            Gmail / SMTP with CV attachment
tests/                   unit + end-to-end tests
```

Job data comes from Remotive, Remote OK, Jobicy, Himalayas and We Work Remotely, whose terms ask that listings link back to them; the dashboard always shows the source and links to the original posting.
