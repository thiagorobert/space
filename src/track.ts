// Propagation helpers: live position, ground track and the ground corridor (swath).

import { eciToEcf, eciToGeodetic, gstime, propagate, type SatRec } from './sat';

export interface SubPoint {
  time: Date;
  lat: number; // deg
  lon: number; // deg, -180..180
  altKm: number;
  speedKmS: number;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

const WGS84_A = 6378.137;
const WGS84_F = 1 / 298.257223563;
const WGS84_B = WGS84_A * (1 - WGS84_F);
const DEG = 180 / Math.PI;

/** Earth-fixed (ECF/ITRF-like) position in km, or null if SGP4 can't propagate to this time. */
export function ecfAt(satrec: SatRec, time: Date): Vec3 | null {
  const pv = propagate(satrec, time);
  if (!pv || !pv.position || typeof pv.position !== 'object') return null;
  const p = pv.position;
  if (![p.x, p.y, p.z].every(Number.isFinite)) return null;
  return eciToEcf(p, gstime(time));
}

export function subPoint(satrec: SatRec, time: Date): SubPoint | null {
  const pv = propagate(satrec, time);
  if (!pv || !pv.position || typeof pv.position !== 'object') return null;
  const { position: p, velocity: v } = pv;
  if (![p.x, p.y, p.z].every(Number.isFinite)) return null;
  const g = eciToGeodetic(p, gstime(time));
  return {
    time,
    lat: g.latitude * DEG,
    lon: normLon(g.longitude * DEG),
    altKm: g.height,
    speedKmS: Math.hypot(v.x, v.y, v.z),
  };
}

export function normLon(lon: number): number {
  return ((((lon + 180) % 360) + 360) % 360) - 180;
}

/** Sub-satellite points from `from` to `to`, `steps` intervals. Failed points are skipped. */
export function groundTrack(satrec: SatRec, from: Date, to: Date, steps: number): SubPoint[] {
  const out: SubPoint[] = [];
  const t0 = from.getTime();
  const dt = (to.getTime() - t0) / steps;
  for (let k = 0; k <= steps; k++) {
    const s = subPoint(satrec, new Date(t0 + k * dt));
    if (s) out.push(s);
  }
  return out;
}

const sub = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const scale = (a: Vec3, k: number): Vec3 => ({ x: a.x * k, y: a.y * k, z: a.z * k });
const add = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
const norm = (a: Vec3): number => Math.hypot(a.x, a.y, a.z);
const unit = (a: Vec3): Vec3 => scale(a, 1 / norm(a));
const cross = (a: Vec3, b: Vec3): Vec3 => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });

/** First intersection of the ray origin + s·dir (s > 0) with the WGS84 ellipsoid, or null. */
export function intersectEllipsoid(origin: Vec3, dir: Vec3): Vec3 | null {
  const k = WGS84_A / WGS84_B; // stretch z so the ellipsoid becomes a sphere of radius A
  const o = { x: origin.x, y: origin.y, z: origin.z * k };
  const d = { x: dir.x, y: dir.y, z: dir.z * k };
  const A = d.x * d.x + d.y * d.y + d.z * d.z;
  const B = 2 * (o.x * d.x + o.y * d.y + o.z * d.z);
  const C = o.x * o.x + o.y * o.y + o.z * o.z - WGS84_A * WGS84_A;
  const disc = B * B - 4 * A * C;
  if (disc < 0) return null;
  const s = (-B - Math.sqrt(disc)) / (2 * A);
  if (s <= 0) return null;
  return add(origin, scale(dir, s));
}

/** Geodetic latitude/longitude (deg) of an Earth-fixed point (Bowring's method). */
export function ecfToLatLon(p: Vec3): { lat: number; lon: number } {
  const e2 = WGS84_F * (2 - WGS84_F);
  const ep2 = e2 / (1 - e2);
  const r = Math.hypot(p.x, p.y);
  const th = Math.atan2(WGS84_A * p.z, WGS84_B * r);
  const lat = Math.atan2(p.z + ep2 * WGS84_B * Math.sin(th) ** 3, r - e2 * WGS84_A * Math.cos(th) ** 3);
  return { lat: lat * DEG, lon: normLon(Math.atan2(p.y, p.x) * DEG) };
}

/**
 * The two ground points a nadir-pointing sensor sees at `halfAngleDeg` off nadir, across the
 * track (left = along +p×v). Same construction as the Orekit Track_Corridor example used in 2022.
 * Beyond the horizon the ray misses Earth; then the edge is clamped to the limb.
 */
export function corridorEdges(p: Vec3, v: Vec3, halfAngleDeg: number): { left: Vec3; right: Vec3; clamped: boolean } | null {
  const nadir = unit(scale(p, -1));
  const ct = unit(cross(p, v));
  const ray = (angRad: number, sign: 1 | -1): Vec3 => add(scale(nadir, Math.cos(angRad)), scale(ct, sign * Math.sin(angRad)));
  const edge = (sign: 1 | -1): { pt: Vec3; clamped: boolean } | null => {
    const a = (halfAngleDeg * Math.PI) / 180;
    const hit = intersectEllipsoid(p, ray(a, sign));
    if (hit) return { pt: hit, clamped: false };
    // Bisect for the largest angle that still hits Earth (the limb).
    let lo = 0;
    let hi = a;
    let best: Vec3 | null = intersectEllipsoid(p, ray(0, sign));
    for (let k = 0; k < 30; k++) {
      const mid = (lo + hi) / 2;
      const h = intersectEllipsoid(p, ray(mid, sign));
      if (h) {
        lo = mid;
        best = h;
      } else hi = mid;
    }
    return best ? { pt: best, clamped: true } : null;
  };
  const l = edge(1);
  const r = edge(-1);
  if (!l || !r) return null;
  return { left: l.pt, right: r.pt, clamped: l.clamped || r.clamped };
}

export interface CorridorSample {
  time: Date;
  center: { lat: number; lon: number };
  left: { lat: number; lon: number };
  right: { lat: number; lon: number };
  clamped: boolean;
}

/** Corridor samples from `from` to `to`. Velocity in the Earth-fixed frame by finite difference. */
export function corridor(satrec: SatRec, from: Date, to: Date, steps: number, halfAngleDeg: number): CorridorSample[] {
  const out: CorridorSample[] = [];
  const t0 = from.getTime();
  const dt = (to.getTime() - t0) / steps;
  for (let k = 0; k <= steps; k++) {
    const t = new Date(t0 + k * dt);
    const p = ecfAt(satrec, t);
    const p2 = ecfAt(satrec, new Date(t.getTime() + 1000));
    if (!p || !p2) continue;
    const v = sub(p2, p);
    const e = corridorEdges(p, v, halfAngleDeg);
    if (!e) continue;
    out.push({ time: t, center: ecfToLatLon(p), left: ecfToLatLon(e.left), right: ecfToLatLon(e.right), clamped: e.clamped });
  }
  return out;
}

/** Great-circle distance in degrees between two lat/lon points. */
export function angularDistanceDeg(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const r = Math.PI / 180;
  const s =
    Math.sin(((b.lat - a.lat) * r) / 2) ** 2 +
    Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lon - a.lon) * r) / 2) ** 2;
  return (2 * Math.asin(Math.min(1, Math.sqrt(s)))) / r;
}
