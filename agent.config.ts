/**
 * Job Hunter Agent: search settings.
 * Edit this file, commit, and Vercel redeploys with the new settings.
 * Secrets (API keys, passwords) go in environment variables, never here.
 */
export const agentConfig = {
  /** Jobs asking for more than this many years are skipped. */
  maxYearsExperience: 2,

  /** Titles containing any of these are a match on their own. */
  roleKeywords: [
    "full stack",
    "full-stack",
    "fullstack",
    "mern",
    "mean stack",
    "web developer",
    "website developer",
    "web engineer",
    "web application developer",
    "javascript developer",
    "typescript developer",
    // Broader titles: the description must still mention a JS/TS tech, and the AI checks the real stack.
    "frontend",
    "front end",
    "front-end",
    "backend",
    "back end",
    "back-end",
    "software engineer",
    "software developer",
  ],

  /**
   * A title like "React Developer" or "Software Engineer (Node.js)" also counts:
   * it needs one of these tech words AND a word like developer/engineer/programmer.
   */
  techKeywords: [
    "javascript",
    "typescript",
    "react",
    "reactjs",
    "react.js",
    "next.js",
    "nextjs",
    "node",
    "nodejs",
    "node.js",
    "express",
    "mongodb",
    "mern",
    "nestjs",
    "vue",
    "angular",
  ],

  /** Titles with these words are skipped (seniority). */
  excludeTitleWords: [
    "senior",
    "sr.",
    "sr ",
    "lead",
    "principal",
    "staff",
    "architect",
    "manager",
    "head of",
    "director",
    "vp ",
    "chief",
    "expert",
  ],

  /** Titles naming a different main stack are skipped (whole-word match). */
  excludeStackWords: [
    ".net",
    "c#",
    "java",
    "php",
    "laravel",
    "python",
    "django",
    "ruby",
    "rails",
    "golang",
    "flutter",
    "react native",
    "android",
    "ios",
    "salesforce",
    "wordpress",
    "shopify",
    "sap",
  ],

  /** Set true to also include internships / trainee roles. */
  allowInternships: false,

  /** Onsite / hybrid jobs must be in one of these cities. */
  onsiteCities: ["lahore", "islamabad", "rawalpindi"],

  /** Remote jobs must be open to one of these regions (or not restricted at all). */
  remoteAllowedRegions: [
    "pakistan",
    "worldwide",
    "anywhere",
    "global",
    "international",
    "asia",
    "apac",
    "south asia",
    "gmt+5",
    "utc+5",
    "pkt",
  ],

  /** Jobs posted longer ago than this are ignored. */
  maxJobAgeDays: 21,

  sources: {
    remotive: true,
    remoteok: true,
    jobicy: true,
    himalayas: true,
    weworkremotely: true,
    /** Needs RAPIDAPI_KEY. Free plan = 200 requests/month, so keep this list to ~5 queries a day. */
    jsearch: {
      enabled: true,
      country: "pk",
      datePosted: "week" as "all" | "today" | "3days" | "week" | "month",
      queries: [
        "full stack developer in Lahore, Pakistan",
        "MERN stack developer in Lahore, Pakistan",
        "full stack developer in Islamabad, Pakistan",
        "MERN stack developer in Islamabad, Pakistan",
        "web developer in Rawalpindi, Pakistan",
      ],
      /**
       * Preferred apply links: the company's own site or one of these platforms (matched
       * against the platform name or the link's domain). Earlier names are preferred.
       */
      allowCompanySite: true,
      freePlatforms: ["linkedin", "indeed", "glassdoor", "rozee", "bayt", "mustakbil", "brightspyre", "careerokay"],
      /**
       * Most Google Jobs results for these cities are listed only on reseller sites. true = keep
       * them as labelled leads, with buttons to find the original post. false = drop them.
       */
      includeResellerLeads: true,
      /** Never treated as a free apply link, even when the source marks it as "direct". */
      paidOrResellers: ["jobleads", "jooble", "jobrapido", "expertini", "pakjobsalert", "jobgether", "whatjobs", "talent.com"],
    },
    /**
     * Off: Jooble's API answers every request with a Cloudflare block page (HTTP 403, Dec 2026).
     * Needs JOOBLE_API_KEY. Free keys have a small lifetime request limit, so only 2 queries a day.
     */
    jooble: {
      enabled: false,
      host: "jooble.org",
      queries: [
        { keywords: "MERN stack developer", location: "Pakistan" },
        { keywords: "full stack developer", location: "Pakistan" },
      ],
    },
  },

  ai: {
    /** Jobs scored below this (0-100) are skipped. */
    minFitScore: 55,
    /** Jobs sent to the AI in one request (fewer requests = friendlier to Gemini's free limits). */
    scoreBatchSize: 8,
    /** Max jobs the AI scores per run; the rest wait for the next run. */
    maxScorePerRun: 64,
    /** Max email drafts written per run. */
    maxDraftsPerRun: 12,
  },

  sending: {
    /** Never send more than this many applications in 24 hours. */
    dailyCap: 25,
    /** Don't email the same address again within this many days. */
    sameAddressCooldownDays: 30,
    /** Pause between emails when sending a batch (ms). */
    gapBetweenEmailsMs: 2500,
    /** Offer a follow-up after this many days without you marking a reply. */
    followUpAfterDays: 6,
  },

  /** A run stops starting new work after this many seconds (Vercel Hobby limit is 300). */
  runBudgetSeconds: 250,
};

export type AgentConfig = typeof agentConfig;
