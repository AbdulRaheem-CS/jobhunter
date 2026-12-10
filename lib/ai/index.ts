/**
 * AI with automatic fallback: Claude API first, then Google Gemini.
 *
 * - ANTHROPIC_API_KEY set → Claude is tried first.
 * - If Claude fails (no credits, bad key, overloaded…) → Gemini (GEMINI_API_KEY).
 * - If neither works → callers fall back to rules + a fixed template.
 */

export class AIUnavailableError extends Error {}

interface Provider {
  name: "claude" | "gemini";
  available: () => boolean;
  call: (system: string, user: string, json: boolean) => Promise<string>;
  /** Minimum pause between calls, to stay inside free-tier rate limits. */
  minGapMs: number;
}

const disabled = new Map<string, string>(); // provider → reason (for this server instance)
const lastCall = new Map<string, number>();

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

class ProviderError extends Error {
  constructor(
    message: string,
    public fatal: boolean,
  ) {
    super(message);
  }
}

const claude: Provider = {
  name: "claude",
  available: () => !!process.env.ANTHROPIC_API_KEY,
  minGapMs: 0,
  async call(system, user) {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "x-api-key": process.env.ANTHROPIC_API_KEY!,
        "anthropic-version": "2023-06-01",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        model: process.env.CLAUDE_MODEL || "claude-haiku-5-5",
        max_tokens: 4000,
        system,
        messages: [{ role: "user", content: user }],
      }),
    });
    const text = await res.text();
    if (!res.ok) {
      // 401 bad key, 403 no access, 400 "credit balance is too low", 404 unknown model → stop using Claude for this run
      const fatal = res.status === 401 || res.status === 403 || res.status === 404 || /credit balance/i.test(text);
      throw new ProviderError(`Claude HTTP ${res.status}: ${text.slice(0, 200)}`, fatal);
    }
    const data = JSON.parse(text) as { content?: { type: string; text?: string }[] };
    return (data.content || []).filter((c) => c.type === "text").map((c) => c.text || "").join("");
  },
};

const gemini: Provider = {
  name: "gemini",
  available: () => !!process.env.GEMINI_API_KEY,
  // Free tier allows only a few requests per minute.
  minGapMs: Number(process.env.GEMINI_MIN_GAP_MS || 7000),
  async call(system, user, json) {
    const model = process.env.GEMINI_MODEL || "gemini-flash-latest";
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: "POST",
      headers: { "x-goog-api-key": process.env.GEMINI_API_KEY!, "content-type": "application/json" },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: "user", parts: [{ text: user }] }],
        generationConfig: { temperature: 0.4, ...(json ? { responseMimeType: "application/json" } : {}) },
      }),
    });
    const text = await res.text();
    if (!res.ok) {
      const fatal = res.status === 400 || res.status === 401 || res.status === 403 || res.status === 404;
      // 429 = rate/quota limit: daily quota exhausted is effectively fatal for this run
      const quota = res.status === 429 && /per.?day|daily|quota/i.test(text);
      throw new ProviderError(`Gemini HTTP ${res.status}: ${text.slice(0, 200)}`, fatal || quota);
    }
    const data = JSON.parse(text) as {
      candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] } }[];
    };
    const parts = data.candidates?.[0]?.content?.parts || [];
    return parts.filter((p) => !p.thought).map((p) => p.text || "").join("");
  },
};

const PROVIDERS: Provider[] = [claude, gemini];

/** Call at the start of each run so a provider that failed earlier gets another chance. */
export function resetAI() {
  disabled.clear();
}

export function aiStatus():{ configured: string[]; disabled: Record<string, string> } {
  return {
    configured: PROVIDERS.filter((p) => p.available()).map((p) => p.name),
    disabled: Object.fromEntries(disabled),
  };
}

export function anyAIConfigured(): boolean {
  return PROVIDERS.some((p) => p.available());
}

/** Calls the first working provider. Returns the text and which provider answered. */
export async function callAI(
  system: string,
  user: string,
  opts: { json?: boolean } = {},
): Promise<{ text: string; provider: string }> {
  const errors: string[] = [];
  for (const p of PROVIDERS) {
    if (!p.available() || disabled.has(p.name)) continue;
    for (let attempt = 0; attempt < 2; attempt++) {
      const wait = (lastCall.get(p.name) || 0) + p.minGapMs - Date.now();
      if (wait > 0) await sleep(wait);
      lastCall.set(p.name, Date.now());
      try {
        const text = await p.call(system, user, !!opts.json);
        if (!text.trim()) throw new ProviderError(`${p.name} returned an empty answer`, false);
        return { text, provider: p.name };
      } catch (e) {
        const err = e as ProviderError;
        errors.push(err.message);
        if (err.fatal) {
          disabled.set(p.name, err.message);
          break;
        }
        if (attempt === 0) await sleep(p.name === "gemini" ? 15_000 : 3_000);
      }
    }
  }
  throw new AIUnavailableError(errors.length ? errors.join(" | ") : "No AI key configured");
}

/** Pulls the JSON object out of a model answer (handles ```json fences and stray text). */
export function parseJsonLoose<T = unknown>(text: string): T {
  const cleaned = text.replace(/```(?:json)?/gi, "").trim();
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    if (start !== -1 && end > start) return JSON.parse(cleaned.slice(start, end + 1)) as T;
    throw new Error("AI answer was not valid JSON");
  }
}
