import { agentConfig } from "@/agent.config";
import type { RawJob, SourceName } from "../types";
import { fetchJobicy, fetchHimalayas, fetchRemoteOk, fetchRemotive, fetchWeWorkRemotely } from "./remote-boards";
import { fetchJooble, fetchJSearch } from "./pakistan";
import { SOURCE_LABELS } from "../labels";

export { SOURCE_LABELS };

export async function fetchAllSources(): Promise<{ jobs: RawJob[]; errors: string[]; counts: Record<string, number> }> {
  const s = agentConfig.sources;
  const tasks: [SourceName, () => Promise<RawJob[]>][] = [];
  if (s.remotive) tasks.push(["remotive", fetchRemotive]);
  if (s.remoteok) tasks.push(["remoteok", fetchRemoteOk]);
  if (s.jobicy) tasks.push(["jobicy", fetchJobicy]);
  if (s.himalayas) tasks.push(["himalayas", fetchHimalayas]);
  if (s.weworkremotely) tasks.push(["weworkremotely", fetchWeWorkRemotely]);
  if (s.jsearch.enabled && process.env.RAPIDAPI_KEY) tasks.push(["jsearch", fetchJSearch]);
  if (s.jooble.enabled && process.env.JOOBLE_API_KEY) tasks.push(["jooble", fetchJooble]);

  const settled = await Promise.allSettled(tasks.map(([, fn]) => fn()));
  const jobs: RawJob[] = [];
  const errors: string[] = [];
  const counts: Record<string, number> = {};
  settled.forEach((r, i) => {
    const name = tasks[i][0];
    if (r.status === "fulfilled") {
      counts[name] = r.value.length;
      jobs.push(...r.value.filter((j) => j.title && j.url));
    } else {
      counts[name] = 0;
      errors.push(`${SOURCE_LABELS[name]}: ${String(r.reason?.message || r.reason).slice(0, 200)}`);
    }
  });
  return { jobs, errors, counts };
}
