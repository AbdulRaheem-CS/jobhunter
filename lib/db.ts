import { MongoClient, type Collection, type Db, type Document } from "mongodb";
import type { JobDoc, RunLog } from "./types";

declare global {
  // Reused across hot reloads and warm serverless invocations.
  var __jobHunterMongo: Promise<MongoClient> | undefined;
  var __jobHunterIndexes: Promise<void> | undefined;
}

function client(): Promise<MongoClient> {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error("MONGODB_URI is not set. Add it in Vercel → Settings → Environment Variables.");
  if (!globalThis.__jobHunterMongo) {
    globalThis.__jobHunterMongo = new MongoClient(uri, { maxPoolSize: 5 }).connect().catch((e) => {
      globalThis.__jobHunterMongo = undefined;
      throw e;
    });
  }
  return globalThis.__jobHunterMongo;
}

export async function db(): Promise<Db> {
  const c = await client();
  const d = c.db(process.env.MONGODB_DB || "job_hunter");
  if (!globalThis.__jobHunterIndexes) {
    globalThis.__jobHunterIndexes = ensureIndexes(d).catch((e) => {
      globalThis.__jobHunterIndexes = undefined;
      throw e;
    });
  }
  await globalThis.__jobHunterIndexes;
  return d;
}

async function ensureIndexes(d: Db) {
  const jobs = d.collection<JobDoc>("jobs");
  await Promise.all([
    jobs.createIndex({ status: 1, createdAt: -1 }),
    jobs.createIndex({ dedupeKey: 1, createdAt: -1 }),
    jobs.createIndex({ applyEmail: 1, sentAt: -1 }),
    jobs.createIndex({ sentAt: -1 }),
    // Junk (filtered/rejected/duplicate) is deleted automatically after purgeAt.
    jobs.createIndex({ purgeAt: 1 }, { expireAfterSeconds: 0 }),
    d.collection<RunLog>("runs").createIndex({ startedAt: -1 }),
  ]);
}

/* Test hook: lets the test suite run the whole pipeline against in-memory collections. */
let testCollections: Record<string, unknown> | null = null;
export function __useTestCollections(c: Record<string, unknown> | null) {
  testCollections = c;
}

export async function jobs(): Promise<Collection<JobDoc>> {
  if (testCollections) return testCollections.jobs as Collection<JobDoc>;
  return (await db()).collection<JobDoc>("jobs");
}

export async function runs(): Promise<Collection<RunLog>> {
  if (testCollections) return testCollections.runs as Collection<RunLog>;
  return (await db()).collection<RunLog>("runs");
}

export async function settingsCollection<T extends Document>(): Promise<Collection<T>> {
  if (testCollections) return testCollections.settings as Collection<T>;
  return (await db()).collection<T>("settings");
}

export const PURGE_AFTER_DAYS = 45;
export function purgeDate(): Date {
  return new Date(Date.now() + PURGE_AFTER_DAYS * 86_400_000);
}
