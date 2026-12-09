import { describe, expect, it } from 'vitest';
import type { OMMJsonObject } from '../src/sat';
import { fromOmm, fromTle, parseElements } from '../src/elements';
import { ISS_1998_TLE } from '../src/content';
import { classify, summarizeOrbit } from '../src/orbit';

const fixture = async (id: number) => fromOmm(((await import(`../e2e/fixtures/${id}.json`)) as { default: OMMJsonObject[] }).default[0]);

describe('orbit summary', () => {
  it('matches the 2022 Space API output for the ISS ("6555 x 6722 km x 51.6 deg")', () => {
    const s = summarizeOrbit(fromTle(ISS_1998_TLE));
    expect(s.perigeeRadiusKm).toBeGreaterThan(6550);
    expect(s.perigeeRadiusKm).toBeLessThan(6560);
    expect(s.apogeeRadiusKm).toBeGreaterThan(6717);
    expect(s.apogeeRadiusKm).toBeLessThan(6727);
    expect(s.inclination).toBeCloseTo(51.6, 1);
    expect(s.periodMin).toBeCloseTo(1440 / 16.05064833, 6);
    expect(s.orbitClass).toBe('LEO');
  });

  it.each([
    [25544, 'LEO', []],
    [20580, 'LEO', []],
    [48274, 'LEO', []],
    [45098, 'LEO', []],
    [24876, 'MEO', ['semi-synchronous']],
    [31862, 'GEO', []],
    [25730, 'LEO', ['polar', 'sun-synchronous', 'retrograde']],
    [21426, 'Molniya', []],
  ])('classifies NORAD %i as %s', async (id, cls, tags) => {
    const s = summarizeOrbit(await fixture(id));
    expect(s.orbitClass).toBe(cls);
    expect(s.tags).toEqual(tags);
  });

  it('classifies TESS-like and inclined geosynchronous orbits', () => {
    // TESS, from its SATCAT entry: 119,094 × 364,455 km, period 20,504 min.
    expect(classify(20504, 119094 - 6378, 364455 - 6378, 0.5, 56)).toBe('HEO');
    expect(classify(1436, 35700, 35870, 0.002, 8)).toBe('GSO');
  });
});

describe('parseElements', () => {
  it('accepts OMM JSON (object or array) and TLE text', () => {
    const json = JSON.stringify([{ OBJECT_NAME: 'X', OBJECT_ID: '2026-001A', EPOCH: '2026-12-09T00:00:00', MEAN_MOTION: 15.5, ECCENTRICITY: 0.001, INCLINATION: 51.6, RA_OF_ASC_NODE: 10, ARG_OF_PERICENTER: 20, MEAN_ANOMALY: 30, NORAD_CAT_ID: 123456, ELEMENT_SET_NO: 999, BSTAR: 0.0001, MEAN_MOTION_DOT: 0, MEAN_MOTION_DDOT: 0 }]);
    const es = parseElements(json);
    expect(es.format).toBe('OMM');
    expect(es.noradId).toBe(123456);
    expect(es.warnings.join(' ')).toMatch(/above 99999/);
    expect(parseElements(ISS_1998_TLE).format).toBe('3LE');
  });

  it('explains what is wrong with bad input', () => {
    expect(() => parseElements('')).toThrow(/Paste/);
    expect(() => parseElements('{nope')).toThrow(/JSON/);
    expect(() => parseElements('{"OBJECT_NAME":"X"}')).toThrow(/missing EPOCH/);
  });
});
