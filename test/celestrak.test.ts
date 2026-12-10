import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CACHE_TTL_MS, CelestrakClient, CelestrakError, HALT_MS, MAX_ERRORS, NOT_FOUND_HALT_MS, parseQuery, queryUrl, type StorageLike } from '../src/celestrak';
import iss from '../e2e/fixtures/25544.json';

class MemStorage implements StorageLike {
  m = new Map<string, string>();
  getItem(k: string) {
    return this.m.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.m.set(k, v);
  }
  removeItem(k: string) {
    this.m.delete(k);
  }
}

let now = 1_800_000_000_000;
let storage: MemStorage;
let fetchMock: ReturnType<typeof vi.fn>;
let client: CelestrakClient;

const ok = () => new Response(JSON.stringify(iss), { status: 200 });

beforeEach(() => {
  now = 1_800_000_000_000;
  storage = new MemStorage();
  fetchMock = vi.fn();
  client = new CelestrakClient({ fetch: fetchMock as unknown as typeof fetch, storage, now: () => now });
});

describe('queries', () => {
  it('parses ids, COSPAR ids and names', () => {
    expect(parseQuery('25544')).toEqual({ kind: 'CATNR', value: 25544 });
    expect(parseQuery('1998-067a')).toEqual({ kind: 'INTDES', value: '1998-067A' });
    expect(parseQuery('hubble')).toEqual({ kind: 'NAME', value: 'HUBBLE' });
    expect(parseQuery('x')).toBeNull();
    expect(parseQuery('  ')).toBeNull();
  });

  it('only ever asks celestrak.org over HTTPS for JSON', () => {
    const u = new URL(queryUrl({ kind: 'CATNR', value: 25544 }));
    expect(u.origin).toBe('https://celestrak.org');
    expect(u.pathname).toBe('/NORAD/elements/gp.php');
    expect(u.searchParams.get('FORMAT')).toBe('json');
    expect(u.searchParams.get('CATNR')).toBe('25544');
  });
});

describe('caching', () => {
  it('serves from cache for 2 hours, then refetches', async () => {
    fetchMock.mockResolvedValue(ok());
    const q = { kind: 'CATNR', value: 25544 } as const;
    const a = await client.lookup(q);
    expect(a.fromCache).toBe(false);
    expect(a.records[0].OBJECT_NAME).toBe('ISS (ZARYA)');
    now += CACHE_TTL_MS - 1000;
    expect((await client.lookup(q)).fromCache).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    now += 2000;
    fetchMock.mockResolvedValue(ok());
    expect((await client.lookup(q)).fromCache).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('shares one request between concurrent lookups', async () => {
    fetchMock.mockResolvedValue(ok());
    const q = { kind: 'CATNR', value: 25544 } as const;
    await Promise.all([client.lookup(q), client.lookup(q), client.lookup(q)]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('error discipline', () => {
  const q = { kind: 'CATNR', value: 25544 } as const;

  it('stops all requests for 2 hours after a 403, using stale cache', async () => {
    fetchMock.mockResolvedValueOnce(ok());
    await client.lookup(q);
    now += CACHE_TTL_MS + 1;
    fetchMock.mockResolvedValueOnce(new Response('GP data has not updated', { status: 403 }));
    const r = await client.lookup(q);
    expect(r.fromCache).toBe(true);
    expect(r.stale).toMatch(/403/);
    // Nothing else goes out, not even other objects.
    await expect(client.lookup({ kind: 'CATNR', value: 20580 })).rejects.toBeInstanceOf(CelestrakError);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    now += HALT_MS + 1;
    fetchMock.mockResolvedValueOnce(ok());
    await client.lookup({ kind: 'CATNR', value: 20580 });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('never retries a network error', async () => {
    fetchMock.mockRejectedValue(new TypeError('offline'));
    await expect(client.lookup(q)).rejects.toThrow(/could not be reached/);
    await expect(client.lookup(q)).rejects.toThrow();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('treats 404 as "not found" with a short pause', async () => {
    fetchMock.mockResolvedValue(new Response('No GP data found', { status: 404 }));
    const err = await client.lookup(q).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(CelestrakError);
    expect((err as CelestrakError).notFound).toBe(true);
    await expect(client.lookup(q)).rejects.toThrow(/30 seconds/);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    now += NOT_FOUND_HALT_MS + 1;
    await client.lookup(q).catch(() => undefined);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it(`caps errors at ${MAX_ERRORS} per 2 hours, far below CelesTrak's 50`, async () => {
    fetchMock.mockImplementation(() => Promise.resolve(new Response('No GP data found', { status: 404 })));
    for (let k = 0; k < 40; k++) {
      await client.lookup({ kind: 'CATNR', value: 90000 + k }).catch(() => undefined);
      now += NOT_FOUND_HALT_MS + 1;
    }
    expect(fetchMock).toHaveBeenCalledTimes(MAX_ERRORS);
    expect(client.halted()?.reason).toMatch(/errors recently/);
  });

  it('pauses on a non-JSON 200 too', async () => {
    fetchMock.mockResolvedValue(new Response('<html>', { status: 200 }));
    await expect(client.lookup(q)).rejects.toThrow(/unexpected/);
    expect(client.halted()).not.toBeNull();
  });
});
