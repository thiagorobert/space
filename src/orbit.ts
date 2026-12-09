// Orbit summary derived from mean elements: size, shape, period and a plain-English class.

export const MU_EARTH = 398600.4418; // km^3/s^2
export const R_EARTH = 6378.137; // km, WGS84 equatorial radius
export const J2 = 1.08262668e-3;
export const SIDEREAL_DAY_MIN = 1436.0682;
export const GEO_ALTITUDE_KM = 35786;
const SUN_SYNC_RATE = 360 / 365.2422; // deg/day the orbit plane must turn to follow the Sun

export interface OrbitSummary {
  periodMin: number;
  semiMajorAxisKm: number;
  perigeeAltKm: number;
  apogeeAltKm: number;
  perigeeRadiusKm: number;
  apogeeRadiusKm: number;
  inclination: number;
  eccentricity: number;
  /** Nodal precession from J2, deg/day (negative = westward). */
  nodalPrecessionDegPerDay: number;
  orbitClass: OrbitClass;
  tags: OrbitTag[];
}

export type OrbitClass = 'LEO' | 'MEO' | 'GEO' | 'GSO' | 'HEO' | 'Molniya';
export type OrbitTag = 'polar' | 'sun-synchronous' | 'retrograde' | 'equatorial' | 'semi-synchronous';

/** Semi-major axis (km) from the mean motion in revolutions per day. */
export function semiMajorAxisFromMeanMotion(revPerDay: number): number {
  const n = (revPerDay * 2 * Math.PI) / 86400; // rad/s
  return Math.cbrt(MU_EARTH / (n * n));
}

export function summarizeOrbit(el: { meanMotion: number; eccentricity: number; inclination: number }): OrbitSummary {
  const a = semiMajorAxisFromMeanMotion(el.meanMotion);
  const e = el.eccentricity;
  const rp = a * (1 - e);
  const ra = a * (1 + e);
  const periodMin = 1440 / el.meanMotion;
  const i = (el.inclination * Math.PI) / 180;
  const p = a * (1 - e * e);
  const nRadPerDay = el.meanMotion * 2 * Math.PI;
  const nodal = ((-1.5 * nRadPerDay * J2 * (R_EARTH / p) ** 2 * Math.cos(i)) * 180) / Math.PI;
  const perigeeAlt = rp - R_EARTH;
  const apogeeAlt = ra - R_EARTH;
  const orbitClass = classify(periodMin, perigeeAlt, apogeeAlt, e, el.inclination);
  const tags: OrbitTag[] = [];
  if (el.inclination >= 80 && el.inclination <= 100) tags.push('polar');
  if (Math.abs(nodal - SUN_SYNC_RATE) < 0.1 && apogeeAlt < 6000) tags.push('sun-synchronous');
  if (el.inclination > 90) tags.push('retrograde');
  if (el.inclination < 5 && orbitClass !== 'GEO') tags.push('equatorial');
  if (orbitClass === 'MEO' && Math.abs(periodMin - SIDEREAL_DAY_MIN / 2) < 20) tags.push('semi-synchronous');
  return {
    periodMin,
    semiMajorAxisKm: a,
    perigeeAltKm: perigeeAlt,
    apogeeAltKm: apogeeAlt,
    perigeeRadiusKm: rp,
    apogeeRadiusKm: ra,
    inclination: el.inclination,
    eccentricity: e,
    nodalPrecessionDegPerDay: nodal,
    orbitClass,
    tags,
  };
}

export function classify(periodMin: number, perigeeAlt: number, apogeeAlt: number, e: number, incDeg: number): OrbitClass {
  if (e > 0.5 && incDeg > 60 && incDeg < 67 && Math.abs(periodMin - SIDEREAL_DAY_MIN / 2) < 60) return 'Molniya';
  if (Math.abs(periodMin - SIDEREAL_DAY_MIN) < 30 && e < 0.05) return incDeg < 3 ? 'GEO' : 'GSO';
  if (apogeeAlt < 2000) return 'LEO';
  if (e >= 0.25 || perigeeAlt > GEO_ALTITUDE_KM + 1000) return 'HEO';
  if (perigeeAlt >= 2000 - 300 && apogeeAlt < GEO_ALTITUDE_KM) return 'MEO';
  return 'HEO';
}

export const CLASS_INFO: Record<OrbitClass, { name: string; text: string }> = {
  LEO: {
    name: 'Low Earth orbit',
    text: 'Below about 2,000 km. Most satellites live here, including the ISS and Starlink: a lap takes about 90–120 minutes.',
  },
  MEO: {
    name: 'Medium Earth orbit',
    text: 'Between about 2,000 km and the geostationary belt at 35,786 km. Navigation constellations such as GPS sit here, around 20,000 km up.',
  },
  GEO: {
    name: 'Geostationary orbit',
    text: 'About 35,786 km up over the equator, going around once per sidereal day: it seems to hang still over one spot, which is why TV dishes never move.',
  },
  GSO: {
    name: 'Geosynchronous orbit (inclined)',
    text: 'One lap per sidereal day like a geostationary satellite, but tilted, so its ground track traces a figure eight instead of a dot.',
  },
  HEO: {
    name: 'High / highly elliptical orbit',
    text: 'Either very stretched or entirely above the geostationary belt. Objects out here can take days per lap.',
  },
  Molniya: {
    name: 'Molniya orbit',
    text: 'A very elliptical, 63.4°-inclined, 12-hour orbit. The satellite lingers for hours near apogee over high northern latitudes, where geostationary satellites sit low on the horizon.',
  },
};

export const TAG_INFO: Record<OrbitTag, string> = {
  polar: 'Passes over or near both poles, so over time it sees the whole Earth.',
  'sun-synchronous': 'The orbit plane turns about 1° a day, in step with the Sun, so it crosses each latitude at the same local time. Popular for imaging and weather.',
  retrograde: 'Inclined more than 90°: it goes around against Earth’s rotation.',
  equatorial: 'Stays close to the equator.',
  'semi-synchronous': 'Two laps per sidereal day, so the ground track repeats daily (as GPS does).',
};

export function formatSummary(s: OrbitSummary): string {
  const km = (x: number) => Math.round(x).toLocaleString('en-US');
  return `${km(s.perigeeAltKm)} × ${km(s.apogeeAltKm)} km × ${s.inclination.toFixed(1)}°`;
}

export function formatPeriod(min: number): string {
  if (min < 120) return `${min.toFixed(1)} min`;
  if (min < 2 * 1440) return `${Math.floor(min / 60)} h ${Math.round(min % 60)} min`;
  return `${(min / 1440).toFixed(1)} days`;
}
