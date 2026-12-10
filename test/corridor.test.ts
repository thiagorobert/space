import { describe, expect, it } from 'vitest';
import type { OMMJsonObject } from '../src/sat';
import { fromOmm } from '../src/elements';
import { angularDistanceDeg, corridor, corridorEdges, ecfToLatLon, groundTrack, intersectEllipsoid } from '../src/track';
import issData from '../e2e/fixtures/25544.json';
import geoData from '../e2e/fixtures/31862.json';

const R = 6378.137;
const iss = fromOmm((issData as OMMJsonObject[])[0]);
const geo = fromOmm((geoData as OMMJsonObject[])[0]);

/** Spherical-Earth Earth-central angle (deg) seen at off-nadir angle eta from altitude h. */
function sphericalHalfWidth(h: number, etaDeg: number): number {
  const eta = (etaDeg * Math.PI) / 180;
  const s = ((R + h) / R) * Math.sin(eta);
  return ((Math.asin(s) - eta) * 180) / Math.PI;
}

describe('ellipsoid intersection', () => {
  it('hits the equator straight down and misses when pointing away', () => {
    const hit = intersectEllipsoid({ x: R + 500, y: 0, z: 0 }, { x: -1, y: 0, z: 0 });
    expect(hit!.x).toBeCloseTo(R, 6);
    expect(intersectEllipsoid({ x: R + 500, y: 0, z: 0 }, { x: 1, y: 0, z: 0 })).toBeNull();
  });
});

describe('corridor geometry', () => {
  it('collapses onto the ground track at 0°', () => {
    const p = { x: R + 420, y: 0, z: 0 };
    const v = { x: 0, y: 7.66, z: 0 };
    const e = corridorEdges(p, v, 0)!;
    expect(ecfToLatLon(e.left).lat).toBeCloseTo(0, 6);
    expect(ecfToLatLon(e.right).lon).toBeCloseTo(0, 6);
  });

  it('matches the spherical-Earth swath width over the equator, symmetric left/right', () => {
    const h = 420;
    const p = { x: R + h, y: 0, z: 0 };
    const v = { x: 0, y: 0, z: 7.66 }; // heading north: cross track is east/west
    const e = corridorEdges(p, v, 35)!;
    const l = ecfToLatLon(e.left);
    const r = ecfToLatLon(e.right);
    expect(l.lat).toBeCloseTo(0, 6);
    expect(r.lat).toBeCloseTo(0, 6);
    expect(Math.abs(l.lon)).toBeCloseTo(sphericalHalfWidth(h, 35), 2);
    expect(l.lon).toBeCloseTo(-r.lon, 6);
    expect(e.clamped).toBe(false);
  });

  it('keeps ISS corridor edges at a steady distance from the track', () => {
    const t0 = iss.epoch;
    const samples = corridor(iss.satrec, t0, new Date(t0.getTime() + 92 * 60000), 46, 35);
    expect(samples.length).toBe(47);
    for (const s of samples) {
      const dl = angularDistanceDeg(s.center, s.left);
      const dr = angularDistanceDeg(s.center, s.right);
      expect(dl).toBeGreaterThan(2.3);
      expect(dl).toBeLessThan(3.2);
      expect(Math.abs(dl - dr)).toBeLessThan(0.1);
    }
  });

  it('clamps to the limb when the sensor looks past the horizon (GEO at 35°)', () => {
    const [s] = corridor(geo.satrec, geo.epoch, new Date(geo.epoch.getTime() + 60000), 1, 35);
    expect(s.clamped).toBe(true);
    // From GEO the limb is about 81° of arc from the sub-satellite point.
    expect(angularDistanceDeg(s.center, s.left)).toBeGreaterThan(80);
    expect(angularDistanceDeg(s.center, s.left)).toBeLessThan(82);
  });
});

describe('ground track', () => {
  it('covers one ISS orbit with longitudes in range', () => {
    const t0 = iss.epoch;
    const pts = groundTrack(iss.satrec, t0, new Date(t0.getTime() + 93 * 60000), 93);
    expect(pts).toHaveLength(94);
    for (const p of pts) {
      expect(p.lon).toBeGreaterThanOrEqual(-180);
      expect(p.lon).toBeLessThan(180);
      expect(Math.abs(p.lat)).toBeLessThanOrEqual(52);
      expect(p.altKm).toBeGreaterThan(380);
      expect(p.altKm).toBeLessThan(450);
    }
  });
});
