/** Minimal in-memory stand-in for the MongoDB collection methods this app uses. */
/* eslint-disable @typescript-eslint/no-explicit-any */

type Doc = Record<string, any>;

function getPath(doc: Doc, path: string): any {
  return path.split(".").reduce((v, k) => (v == null ? undefined : v[k]), doc as any);
}

function eq(a: any, b: any): boolean {
  if (a instanceof Date && b instanceof Date) return a.getTime() === b.getTime();
  return a === b;
}

function cmp(a: any, b: any): number {
  const x = a instanceof Date ? a.getTime() : a;
  const y = b instanceof Date ? b.getTime() : b;
  if (x == null && y == null) return 0;
  if (x == null) return -1;
  if (y == null) return 1;
  return x < y ? -1 : x > y ? 1 : 0;
}

export function matches(doc: Doc, filter: Doc): boolean {
  return Object.entries(filter).every(([key, cond]) => {
    if (key === "$or") return (cond as Doc[]).some((f) => matches(doc, f));
    const v = getPath(doc, key);
    if (cond && typeof cond === "object" && !(cond instanceof Date) && !Array.isArray(cond)) {
      return Object.entries(cond).every(([op, arg]) => {
        switch (op) {
          case "$in":
            return (arg as any[]).some((a) => eq(v, a));
          case "$ne":
            return !eq(v, arg);
          case "$gte":
            return v != null && cmp(v, arg) >= 0;
          case "$exists":
            return (v !== undefined) === arg;
          default:
            throw new Error(`fake-mongo: unsupported operator ${op}`);
        }
      });
    }
    return eq(v, cond);
  });
}

class Cursor {
  private sortSpec: Doc | null = null;
  private max = Infinity;
  constructor(private docs: Doc[]) {}
  sort(spec: Doc) {
    this.sortSpec = spec;
    return this;
  }
  limit(n: number) {
    this.max = n;
    return this;
  }
  async toArray() {
    const out = [...this.docs];
    if (this.sortSpec) {
      const keys = Object.entries(this.sortSpec);
      out.sort((a, b) => {
        for (const [k, dir] of keys) {
          const c = cmp(getPath(a, k), getPath(b, k));
          if (c) return c * (dir as number);
        }
        return 0;
      });
    }
    return out.slice(0, this.max).map((d) => structuredClone(d));
  }
}

export class FakeCollection {
  docs: Doc[] = [];
  find(filter: Doc = {}) {
    return new Cursor(this.docs.filter((d) => matches(d, filter)));
  }
  async findOne(filter: Doc = {}, opts: { sort?: Doc } = {}) {
    let c = this.find(filter);
    if (opts.sort) c = c.sort(opts.sort);
    return (await c.limit(1).toArray())[0] ?? null;
  }
  async insertOne(doc: Doc) {
    this.docs.push(structuredClone(doc));
    return { acknowledged: true };
  }
  async insertMany(docs: Doc[]) {
    for (const d of docs) {
      if (d._id != null && this.docs.some((x) => x._id === d._id)) throw new Error("E11000 duplicate key");
      this.docs.push(structuredClone(d));
    }
    return { acknowledged: true };
  }
  private apply(doc: Doc, update: Doc) {
    for (const [k, v] of Object.entries(update.$set || {})) doc[k] = structuredClone(v);
    for (const [k, v] of Object.entries(update.$inc || {})) doc[k] = (doc[k] || 0) + (v as number);
  }
  async updateOne(filter: Doc, update: Doc, opts: { upsert?: boolean } = {}) {
    const doc = this.docs.find((d) => matches(d, filter));
    if (doc) {
      this.apply(doc, update);
      return { matchedCount: 1 };
    }
    if (opts.upsert) {
      const fresh: Doc = { ...filter };
      this.apply(fresh, update);
      this.docs.push(fresh);
    }
    return { matchedCount: 0 };
  }
  async updateMany(filter: Doc, update: Doc) {
    const hits = this.docs.filter((d) => matches(d, filter));
    hits.forEach((d) => this.apply(d, update));
    return { matchedCount: hits.length };
  }
  async countDocuments(filter: Doc = {}) {
    return this.docs.filter((d) => matches(d, filter)).length;
  }
}
