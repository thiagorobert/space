// One internal representation for an element set, whichever format it came in.
// OMM (Orbit Mean-elements Message, CCSDS) is the internal format: unlike the TLE it has no
// 5-character limit on the catalog number, so objects 100000+ work too.

import { json2satrec, twoline2satrec, type OMMJsonObject, type SatRec } from './sat';
import { formatTle, parseTle, TleError, type ParsedTle } from './tle';

export interface DisplayField {
  key: string;
  label: string;
  value: string;
  help: string;
  raw?: string;
  line?: 0 | 1 | 2;
}

export interface ElementSet {
  format: 'TLE' | '3LE' | 'OMM';
  name: string;
  noradId: number;
  objectId: string;
  epoch: Date;
  meanMotion: number; // rev/day
  eccentricity: number;
  inclination: number; // deg
  raan: number;
  argPerigee: number;
  meanAnomaly: number;
  bstar: number;
  omm: OMMJsonObject;
  tle: ParsedTle | null;
  satrec: SatRec;
  fields: DisplayField[];
  warnings: string[];
}

export class ElementsError extends Error {}

const OMM_HELP: Record<string, [string, string]> = {
  OBJECT_NAME: ['Name', 'The object name as cataloged.'],
  OBJECT_ID: ['International designator', 'COSPAR id: launch year, launch number that year, and the piece letter.'],
  NORAD_CAT_ID: ['Catalog number', 'The NORAD / US Space Force catalog id. In OMM it is a plain number with no 5-digit limit.'],
  EPOCH: ['Epoch', 'The moment (UTC) these mean elements describe. Predictions drift the further you get from it.'],
  MEAN_MOTION: ['Mean motion', 'Orbits per day. It sets the size of the orbit.'],
  ECCENTRICITY: ['Eccentricity', 'How stretched the orbit is: 0 is a circle, close to 1 a long thin ellipse.'],
  INCLINATION: ['Inclination', 'Tilt of the orbit relative to the equator, in degrees.'],
  RA_OF_ASC_NODE: ['Right ascension of ascending node', 'Where the orbit crosses the equator going north, measured among the stars.'],
  ARG_OF_PERICENTER: ['Argument of perigee', 'Where along the orbit the lowest point sits, measured from the ascending node.'],
  MEAN_ANOMALY: ['Mean anomaly', 'Where the object was on its orbit at the epoch, as an averaged angle from perigee.'],
  EPHEMERIS_TYPE: ['Ephemeris type', '0 means the elements are made for SGP4/SDP4.'],
  CLASSIFICATION_TYPE: ['Classification', 'U = unclassified.'],
  ELEMENT_SET_NO: ['Element set number', 'A running counter of element sets for this object.'],
  REV_AT_EPOCH: ['Revolution number', 'Orbits completed at the epoch.'],
  BSTAR: ['B* drag term', 'How strongly atmospheric drag slows this object, in 1/Earth radii.'],
  MEAN_MOTION_DOT: ['Mean motion, 1st derivative', 'Rate of change of mean motion (rev/day²). Ignored by SGP4.'],
  MEAN_MOTION_DDOT: ['Mean motion, 2nd derivative', 'Second derivative of mean motion (rev/day³). Ignored by SGP4.'],
};

const num = (v: unknown, what: string): number => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  if (!Number.isFinite(n)) throw new ElementsError(`OMM field ${what} is missing or not a number.`);
  return n;
};

/** Parse an OMM EPOCH ("2026-12-09T12:26:59.258688", UTC, no zone) to a Date. */
export function parseOmmEpoch(s: string): Date {
  const iso = /[zZ]|[+-]\d\d:?\d\d$/.test(s) ? s : `${s}Z`;
  // Date can't take more than millisecond precision in every engine; trim extra digits.
  const d = new Date(iso.replace(/(\.\d{3})\d+/, '$1'));
  if (Number.isNaN(d.getTime())) throw new ElementsError(`Can't read the OMM EPOCH "${s}".`);
  return d;
}

export function fromOmm(obj: OMMJsonObject, format: 'OMM' = 'OMM'): ElementSet {
  for (const k of ['EPOCH', 'MEAN_MOTION', 'ECCENTRICITY', 'INCLINATION', 'RA_OF_ASC_NODE', 'ARG_OF_PERICENTER', 'MEAN_ANOMALY', 'NORAD_CAT_ID']) {
    if (obj[k] === undefined || obj[k] === null || obj[k] === '') throw new ElementsError(`OMM is missing ${k}.`);
  }
  const epoch = parseOmmEpoch(String(obj.EPOCH));
  const omm: OMMJsonObject = {
    ...obj,
    OBJECT_NAME: String(obj.OBJECT_NAME ?? ''),
    OBJECT_ID: String(obj.OBJECT_ID ?? ''),
    BSTAR: obj.BSTAR ?? 0,
    MEAN_MOTION_DOT: obj.MEAN_MOTION_DOT ?? 0,
    MEAN_MOTION_DDOT: obj.MEAN_MOTION_DDOT ?? 0,
    ELEMENT_SET_NO: obj.ELEMENT_SET_NO ?? 999,
  };
  let satrec: SatRec;
  try {
    satrec = json2satrec(omm);
  } catch (e) {
    throw new ElementsError(`SGP4 couldn't initialise from this OMM: ${(e as Error).message}`);
  }
  const fields: DisplayField[] = Object.entries(OMM_HELP)
    .filter(([k]) => obj[k] !== undefined)
    .map(([k, [label, help]]) => ({ key: k, label, help, value: String(obj[k]), raw: `"${k}": ${JSON.stringify(obj[k])}` }));
  const warnings: string[] = [];
  const noradId = num(obj.NORAD_CAT_ID, 'NORAD_CAT_ID');
  if (noradId > 99999) warnings.push(`Catalog number ${noradId} is above 99999, so a classic TLE can't hold it. This is why Orbits uses OMM.`);
  return {
    format,
    name: omm.OBJECT_NAME || `#${noradId}`,
    noradId,
    objectId: omm.OBJECT_ID,
    epoch,
    meanMotion: num(obj.MEAN_MOTION, 'MEAN_MOTION'),
    eccentricity: num(obj.ECCENTRICITY, 'ECCENTRICITY'),
    inclination: num(obj.INCLINATION, 'INCLINATION'),
    raan: num(obj.RA_OF_ASC_NODE, 'RA_OF_ASC_NODE'),
    argPerigee: num(obj.ARG_OF_PERICENTER, 'ARG_OF_PERICENTER'),
    meanAnomaly: num(obj.MEAN_ANOMALY, 'MEAN_ANOMALY'),
    bstar: num(omm.BSTAR, 'BSTAR'),
    omm,
    tle: null,
    satrec,
    fields,
    warnings,
  };
}

export function fromTle(text: string): ElementSet {
  const t = parseTle(text);
  let satrec: SatRec;
  try {
    satrec = twoline2satrec(t.line1, t.line2);
  } catch (e) {
    throw new ElementsError(`SGP4 couldn't initialise from this TLE: ${(e as Error).message}`);
  }
  const omm: OMMJsonObject = {
    OBJECT_NAME: t.name ?? '',
    OBJECT_ID: t.objectId,
    EPOCH: t.epoch.toISOString().replace('Z', ''),
    MEAN_MOTION: t.meanMotion,
    ECCENTRICITY: t.eccentricity,
    INCLINATION: t.inclination,
    RA_OF_ASC_NODE: t.raan,
    ARG_OF_PERICENTER: t.argPerigee,
    MEAN_ANOMALY: t.meanAnomaly,
    EPHEMERIS_TYPE: 0,
    CLASSIFICATION_TYPE: t.classification === 'C' ? 'C' : 'U',
    NORAD_CAT_ID: t.catalogNumber,
    ELEMENT_SET_NO: t.elementSetNo,
    REV_AT_EPOCH: t.revAtEpoch,
    BSTAR: t.bstar,
    MEAN_MOTION_DOT: t.meanMotionDot,
    MEAN_MOTION_DDOT: t.meanMotionDdot,
  };
  return {
    format: t.name ? '3LE' : 'TLE',
    name: t.name ?? `#${t.catalogNumber}`,
    noradId: t.catalogNumber,
    objectId: t.objectId,
    epoch: t.epoch,
    meanMotion: t.meanMotion,
    eccentricity: t.eccentricity,
    inclination: t.inclination,
    raan: t.raan,
    argPerigee: t.argPerigee,
    meanAnomaly: t.meanAnomaly,
    bstar: t.bstar,
    omm,
    tle: t,
    satrec,
    fields: t.fields,
    warnings: t.warnings,
  };
}

/** Accept a pasted TLE / 3LE or OMM JSON (object, or an array whose first item is used). */
export function parseElements(text: string): ElementSet {
  const s = text.trim();
  if (!s) throw new ElementsError('Paste a TLE, a 3LE or OMM JSON first.');
  if (s.startsWith('{') || s.startsWith('[')) {
    let data: unknown;
    try {
      data = JSON.parse(s);
    } catch {
      throw new ElementsError("That looks like JSON but it doesn't parse.");
    }
    const list = Array.isArray(data) ? data : [data];
    if (list.length === 0 || typeof list[0] !== 'object' || list[0] === null) throw new ElementsError('The JSON has no OMM object in it.');
    const es = fromOmm(list[0] as OMMJsonObject);
    if (list.length > 1) es.warnings.unshift(`The JSON holds ${list.length} objects; showing the first.`);
    return es;
  }
  try {
    return fromTle(s);
  } catch (e) {
    if (e instanceof TleError || e instanceof ElementsError) throw new ElementsError(e.message);
    throw e;
  }
}

/**
 * The classic TLE for an element set: the pasted one, or one written from OMM. Returns null when
 * the catalog number doesn't fit even with Alpha-5 (above 339999).
 */
export function asTle(es: ElementSet): ParsedTle | null {
  if (es.tle) return es.tle;
  const o = es.omm;
  try {
    const t = formatTle({
      name: es.name,
      catalogNumber: es.noradId,
      classification: o.CLASSIFICATION_TYPE === 'C' ? 'C' : 'U',
      objectId: es.objectId,
      epoch: es.epoch,
      meanMotionDot: Number(o.MEAN_MOTION_DOT ?? 0),
      meanMotionDdot: Number(o.MEAN_MOTION_DDOT ?? 0),
      bstar: es.bstar,
      elementSetNo: Number(o.ELEMENT_SET_NO ?? 999),
      inclination: es.inclination,
      raan: es.raan,
      eccentricity: es.eccentricity,
      argPerigee: es.argPerigee,
      meanAnomaly: es.meanAnomaly,
      meanMotion: es.meanMotion,
      revAtEpoch: Number(o.REV_AT_EPOCH ?? 0),
    });
    return parseTle(t.text);
  } catch {
    return null;
  }
}
