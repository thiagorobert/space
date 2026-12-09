import { describe, expect, it } from 'vitest';
import {
  checkLine,
  decodeCatalogNumber,
  encodeCatalogNumber,
  formatExpField,
  formatTle,
  parseExpField,
  parseTle,
  tleChecksum,
} from '../src/tle';
import { ISS_1998_TLE } from '../src/content';

const [, L1, L2] = ISS_1998_TLE.split('\n');

describe('TLE checksum', () => {
  it('validates the ISS element set from the 2022 post', () => {
    expect(tleChecksum(L1)).toBe(6);
    expect(tleChecksum(L2)).toBe(5);
    expect(checkLine(L1).ok).toBe(true);
    expect(checkLine(L2).ok).toBe(true);
  });

  it('flags a mistyped digit', () => {
    const bad = L2.replace('051.5908', '051.5909');
    const r = checkLine(bad);
    expect(r.ok).toBe(false);
    expect(r.expected).toBe(6);
    expect(r.actual).toBe(5);
  });

  it('counts minus signs as 1', () => {
    expect(tleChecksum('-'.repeat(3) + ' '.repeat(65))).toBe(3);
  });
});

describe('Alpha-5 catalog numbers', () => {
  it.each([
    ['25544', 25544],
    ['00005', 5],
    ['A0000', 100000],
    ['E8493', 148493],
    ['H9999', 179999],
    ['J0000', 180000], // I is skipped
    ['P0000', 230000], // O is skipped
    ['Z9999', 339999],
  ])('%s → %i', (field, n) => {
    expect(decodeCatalogNumber(field)).toBe(n);
    expect(encodeCatalogNumber(n)).toBe(field);
  });

  it('rejects I and O and numbers past Z9999', () => {
    expect(() => decodeCatalogNumber('I0000')).toThrow();
    expect(() => decodeCatalogNumber('O1234')).toThrow();
    expect(() => encodeCatalogNumber(340000)).toThrow();
  });
});

describe('exponent fields', () => {
  it('parses and formats the assumed-decimal notation', () => {
    expect(parseExpField(' 11563-4')).toBeCloseTo(0.11563e-4, 12);
    expect(parseExpField('-11606-4')).toBeCloseTo(-0.11606e-4, 12);
    expect(parseExpField(' 00000+0')).toBe(0);
    expect(parseExpField(' 00000-0')).toBe(0);
    expect(formatExpField(0.11563e-4)).toBe(' 11563-4');
    expect(formatExpField(-0.000107)).toBe('-10700-3');
    expect(formatExpField(0)).toBe(' 00000+0');
  });
});

describe('parseTle', () => {
  it('decodes the 1998 ISS 3LE', () => {
    const t = parseTle(ISS_1998_TLE);
    expect(t.name).toBe('ISS (ZARYA)');
    expect(t.catalogNumber).toBe(25544);
    expect(t.objectId).toBe('1998-067A');
    expect(t.epoch.toISOString()).toBe('1998-11-20T06:50:00.000Z');
    expect(t.inclination).toBe(51.5908);
    expect(t.raan).toBe(168.3788);
    expect(t.eccentricity).toBeCloseTo(0.0125362, 10);
    expect(t.argPerigee).toBe(86.4185);
    expect(t.meanAnomaly).toBe(359.7454);
    expect(t.meanMotion).toBe(16.05064833);
    expect(t.meanMotionDot).toBeCloseTo(-0.00007314, 12);
    expect(t.meanMotionDdot).toBeCloseTo(0.11563e-4 * 6, 12);
    expect(t.bstar).toBe(0);
    expect(t.elementSetNo).toBe(999);
    expect(t.revAtEpoch).toBe(0);
    expect(t.warnings).toEqual([]);
    expect(t.fields.find((f) => f.key === 'inclination')?.help).toMatch(/equator/);
  });

  it('accepts a bare 2-line TLE and a "0 NAME" 3LE line', () => {
    expect(parseTle(`${L1}\n${L2}`).name).toBeNull();
    expect(parseTle(`0 ISS (ZARYA)\n${L1}\n${L2}`).name).toBe('ISS (ZARYA)');
  });

  it('warns on a bad checksum but still decodes', () => {
    const t = parseTle(`${L1}\n${L2.slice(0, 68)}9`);
    expect(t.checksums.line2.ok).toBe(false);
    expect(t.warnings.join(' ')).toMatch(/checksum/);
  });

  it('rejects short or missing lines', () => {
    expect(() => parseTle('hello')).toThrow(/two lines/);
    expect(() => parseTle(`${L1.slice(0, 60)}\n${L2}`)).toThrow(/69 characters/);
  });

  it('reads Alpha-5 element sets', () => {
    const l1 = withSum(`1 A0001U 26001A   26190.50000000  .00000000  00000+0  00000+0 0  999`);
    const l2 = withSum(`2 A0001  97.5000 100.0000 0010000  90.0000 270.0000 15.00000000    1`);
    const t = parseTle(`${l1}\n${l2}`);
    expect(t.catalogNumber).toBe(100001);
    expect(t.alpha5).toBe(true);
    expect(t.objectId).toBe('2026-001A');
  });
});

describe('formatTle', () => {
  it('round-trips the 1998 ISS element set', () => {
    const t = parseTle(ISS_1998_TLE);
    const out = formatTle({ ...t, name: t.name ?? undefined });
    const back = parseTle(out.text);
    expect(back.checksums.line1.ok && back.checksums.line2.ok).toBe(true);
    expect(out.line1).toBe(L1);
    // Same values; the original pads angles with leading zeros ("051.5908").
    expect(out.line2).toBe(L2.replace('051.5908', ' 51.5908').replace('086.4185', ' 86.4185'));
  });
});

function withSum(line68: string): string {
  return line68.padEnd(68, ' ') + String(tleChecksum(line68.padEnd(68, ' ')));
}
