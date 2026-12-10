// CelesTrak GP lookups, done politely.
//
// CelesTrak's policy (GP data formats FAQ): data updates at most every 2 hours; more than
// 50 HTTP errors in 2 hours gets an IP firewalled; use celestrak.org (celestrak.com answers 301,
// which counts as an error). So this client:
//   - only talks to https://celestrak.org with FORMAT=json, one object or one name query at a time;
//   - caches every answer in localStorage and won't refetch it for 2 hours;
//   - never retries; after ANY non-200 response (or network error) it stops making requests for a
//     cool-down period and falls back to cached data. "Not found" (404) is CelesTrak's normal
//     answer for an unknown id or name, so its cool-down is short (30 s); anything else pauses
//     2 hours. Errors are also counted: after MAX_ERRORS in 2 hours everything pauses until the
//     window clears, so one visitor can never get near CelesTrak's 50-error threshold.
//   - never fetches whole groups (GROUP=active, starlink, …) from the browser.

import type { OMMJsonObject } from './sat';

export const CELESTRAK_GP = 'https://celestrak.org/NORAD/elements/gp.php';
export const CACHE_TTL_MS = 2 * 60 * 60 * 1000;
export const HALT_MS = 2 * 60 * 60 * 1000;
export const NOT_FOUND_HALT_MS = 30 * 1000;
export const MAX_ERRORS = 5;
const ERRORS_KEY = 'orbits:celestrak-errors';
const PREFIX = 'orbits:gp:';
const HALT_KEY = 'orbits:celestrak-halt';

export type Query = { kind: 'CATNR'; value: number } | { kind: 'NAME'; value: string } | { kind: 'INTDES'; value: string };

export interface GpResult {
  query: Query;
  records: OMMJsonObject[];
  fetchedAt: number;
  fromCache: boolean;
  /** Set when the cache was used because CelesTrak is paused or failed. */
  stale?: string;
}

export class CelestrakError extends Error {
  constructor(
    message: string,
    readonly status: number | null,
    readonly notFound = false,
  ) {
    super(message);
  }
}

interface Halt {
  until: number;
  reason: string;
}

export interface StorageLike {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
  removeItem(k: string): void;
}

export interface ClientDeps {
  fetch: typeof fetch;
  storage: StorageLike;
  now: () => number;
}

/** Turn what the user typed into a CelesTrak query: a catalog number, a COSPAR id or a name. */
export function parseQuery(input: string): Query | null {
  const s = input.trim();
  if (!s) return null;
  if (/^\d{1,9}$/.test(s)) return { kind: 'CATNR', value: Number(s) };
  if (/^\d{4}-\d{3}[A-Z]{0,3}$/i.test(s)) return { kind: 'INTDES', value: s.toUpperCase() };
  if (s.length < 3) return null;
  return { kind: 'NAME', value: s.toUpperCase() };
}

export function queryUrl(q: Query): string {
  const u = new URL(CELESTRAK_GP);
  u.searchParams.set(q.kind, String(q.value));
  u.searchParams.set('FORMAT', 'json');
  return u.toString();
}

const cacheKey = (q: Query) => `${PREFIX}${q.kind}:${String(q.value)}`;

export class CelestrakClient {
  private inflight = new Map<string, Promise<GpResult>>();

  constructor(private deps: ClientDeps) {}

  halted(): Halt | null {
    const raw = this.deps.storage.getItem(HALT_KEY);
    if (!raw) return null;
    try {
      const h = JSON.parse(raw) as Halt;
      if (h.until > this.deps.now()) return h;
    } catch {
      /* ignore */
    }
    this.deps.storage.removeItem(HALT_KEY);
    return null;
  }

  private halt(ms: number, reason: string): void {
    const now = this.deps.now();
    // Count the error; too many in the window pauses everything until the oldest one ages out.
    let errors: number[] = [];
    try {
      errors = (JSON.parse(this.deps.storage.getItem(ERRORS_KEY) ?? '[]') as number[]).filter((t) => now - t < HALT_MS);
    } catch {
      /* ignore */
    }
    errors.push(now);
    this.deps.storage.setItem(ERRORS_KEY, JSON.stringify(errors));
    let until = now + ms;
    if (errors.length >= MAX_ERRORS) {
      until = Math.max(until, errors[0] + HALT_MS);
      reason = `CelesTrak returned ${errors.length} errors recently, so Orbits paused its requests.`;
    }
    this.deps.storage.setItem(HALT_KEY, JSON.stringify({ until, reason } satisfies Halt));
  }

  cached(q: Query): { fetchedAt: number; records: OMMJsonObject[] } | null {
    const raw = this.deps.storage.getItem(cacheKey(q));
    if (!raw) return null;
    try {
      const c = JSON.parse(raw) as { fetchedAt: number; records: OMMJsonObject[] };
      if (Array.isArray(c.records) && typeof c.fetchedAt === 'number') return c;
    } catch {
      /* ignore */
    }
    return null;
  }

  async lookup(q: Query): Promise<GpResult> {
    const key = cacheKey(q);
    const pending = this.inflight.get(key);
    if (pending) return pending;
    const p = this.doLookup(q).finally(() => this.inflight.delete(key));
    this.inflight.set(key, p);
    return p;
  }

  private async doLookup(q: Query): Promise<GpResult> {
    const now = this.deps.now();
    const cached = this.cached(q);
    if (cached && now - cached.fetchedAt < CACHE_TTL_MS) {
      return { query: q, records: cached.records, fetchedAt: cached.fetchedAt, fromCache: true };
    }
    const h = this.halted();
    if (h) {
      if (cached) return { query: q, records: cached.records, fetchedAt: cached.fetchedAt, fromCache: true, stale: h.reason };
      throw new CelestrakError(`${h.reason} Try again after ${new Date(h.until).toLocaleTimeString()}.`, null);
    }
    let res: Response;
    try {
      res = await this.deps.fetch(queryUrl(q), { headers: { Accept: 'application/json' }, cache: 'no-store' });
    } catch {
      this.halt(HALT_MS, 'CelesTrak could not be reached, so Orbits paused its requests.');
      return this.fallback(q, cached, 'CelesTrak could not be reached.');
    }
    if (res.status !== 200) {
      const body = await res.text().catch(() => '');
      if (res.status === 404) {
        this.halt(NOT_FOUND_HALT_MS, 'CelesTrak had no data for the last search, so Orbits waits 30 seconds before asking again.');
        throw new CelestrakError(body.trim() || 'No GP data found.', 404, true);
      }
      this.halt(HALT_MS, `CelesTrak answered ${res.status}, so Orbits paused its requests for 2 hours.`);
      return this.fallback(q, cached, `CelesTrak answered ${res.status}.`);
    }
    const text = await res.text();
    let records: OMMJsonObject[];
    try {
      const data = JSON.parse(text) as unknown;
      if (!Array.isArray(data)) throw new Error('not a list');
      records = data as OMMJsonObject[];
    } catch {
      this.halt(HALT_MS, 'CelesTrak sent something unexpected, so Orbits paused its requests for 2 hours.');
      return this.fallback(q, cached, 'CelesTrak sent something unexpected.');
    }
    const fetchedAt = this.deps.now();
    try {
      this.deps.storage.setItem(cacheKey(q), JSON.stringify({ fetchedAt, records }));
    } catch {
      /* storage full: still return the data */
    }
    return { query: q, records, fetchedAt, fromCache: false };
  }

  private fallback(q: Query, cached: { fetchedAt: number; records: OMMJsonObject[] } | null, why: string): GpResult {
    if (cached) return { query: q, records: cached.records, fetchedAt: cached.fetchedAt, fromCache: true, stale: why };
    throw new CelestrakError(`${why} No cached copy is available.`, null);
  }
}
