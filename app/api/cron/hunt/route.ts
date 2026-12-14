import { runs } from "@/lib/db";
import { runHunt } from "@/lib/pipeline";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Called once a day by Vercel Cron (see vercel.json). */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return new Response("Unauthorized", { status: 401 });
  }
  // A second scheduled call the same morning would only burn the JSearch monthly quota.
  const recent = await (await runs()).findOne({
    trigger: "cron",
    startedAt: { $gte: new Date(Date.now() - 12 * 3_600_000) },
  });
  if (recent) return Response.json({ skipped: "Already ran in the last 12 hours", startedAt: recent.startedAt });
  const log = await runHunt("cron");
  return Response.json(log);
}
