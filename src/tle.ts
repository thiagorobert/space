// Two-line element set (TLE) parsing: fields, checksums and Alpha-5 catalog numbers.
// Column positions follow the CelesTrak / Space-Track format documentation (1-based in the docs,
// 0-based slices here).

export interface TleField {
  key: string;
  label: string;
  line: 0 | 1 | 2;
  /** Raw characters from the line. */
  raw: string;
  /** Human-readable value. */
  value: string;
  /** Plain-English explanation, shown as a tooltip. */
  help: string;
}

export interface ParsedTle {
  name: string | null;
  line1: string;
  line2: string;
  catalogNumber: number;
  catalogRaw: string;
  alpha5: boolean;
  classification: string;
  intlDesignator: string;
  /** ISO-like COSPAR id, e.g. 1998-067A. */
  objectId: string;
  epoch: Date;
  epochYear: number;
  epochDay: number;
  meanMotionDot: number; // rev/day^2 (the field holds ndot/2)
  meanMotionDdot: number; // rev/day^3 (the field holds nddot/6)
  bstar: number; // 1/earth radii
  ephemerisType: number;
  elementSetNo: number;
  inclination: number; // deg
  raan: number; // deg
  eccentricity: number;
  argPerigee: number; // deg
  meanAnomaly: number; // deg
  meanMotion: number; // rev/day
  revAtEpoch: number;
  checksums: { line1: ChecksumResult; line2: ChecksumResult };
  fields: TleField[];
  warnings: string[];
}

export interface ChecksumResult {
  expected: number;
  actual: number | null;
  ok: boolean;
}

export class TleError extends Error {}

/** TLE checksum: sum of all digits in columns 1–68, minus signs count as 1, modulo 10. */
export function tleChecksum(line: string): number {
  let sum = 0;
  for (const ch of line.slice(0, 68)) {
    if (ch >= '0' && ch <= '9') sum += ch.charCodeAt(0) - 48;
    else if (ch === '-') sum += 1;
  }
  return sum % 10;
}

export function checkLine(line: string): ChecksumResult {
  const expected = tleChecksum(line);
  const c = line.charAt(68);
  const actual = c >= '0' && c <= '9' ? Number(c) : null;
  return { expected, actual, ok: actual === expected };
}

const ALPHA5 = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // A=10 … Z=33; I and O are skipped (they look like 1 and 0)

/**
 * Decode a 5-character TLE catalog number. Plain digits give 0–99999. Alpha-5 replaces the first
 * digit with a letter, so "A0000" is 100000 and "Z9999" is 339999.
 */
export function decodeCatalogNumber(field: string): number {
  const f = field.trim();
  if (/^\d{1,5}$/.test(f)) return Number(f);
  const m = /^([A-Z])(\d{4})$/.exec(f);
  if (m) {
    const idx = ALPHA5.indexOf(m[1]);
    if (idx < 0) throw new TleError(`"${m[1]}" isn't a valid Alpha-5 letter (I and O are not used).`);
    return (idx + 10) * 10000 + Number(m[2]);
  }
  throw new TleError(`"${field}" isn't a valid catalog number.`);
}

/** Encode a catalog number for the 5-character TLE field (Alpha-5 above 99999). */
export function encodeCatalogNumber(n: number): string {
  if (!Number.isInteger(n) || n < 0 || n > 339999) {
    throw new TleError(`Catalog number ${n} can't be written in a TLE (the limit is 339999).`);
  }
  if (n <= 99999) return String(n).padStart(5, '0');
  const lead = Math.floor(n / 10000);
  return ALPHA5[lead - 10] + String(n % 10000).padStart(4, '0');
}

/** Parse the "assumed decimal point + exponent" format, e.g. " 11563-4" → 0.11563e-4. */
export function parseExpField(field: string): number {
  const f = field.trim();
  if (f === '' || /^[+-]?0+[+-]0$/.test(f)) return 0;
  const m = /^([+-]?)(\d+)([+-]\d)$/.exec(f);
  if (!m) throw new TleError(`"${field}" isn't in the TLE exponent format.`);
  const mant = Number(`0.${m[2]}`);
  return (m[1] === '-' ? -mant : mant) * 10 ** Number(m[3]);
}

function parseNum(s: string, what: string): number {
  const t = s.trim();
  // A leading "." or "-." is allowed (the ndot field), as are leading zeros.
  if (t === '' || !/^[+-]?(\d+\.?\d*|\.\d+)$/.test(t)) throw new TleError(`Can't read the ${what} ("${s}").`);
  return Number(t);
}

/** Convert a TLE epoch (2-digit year + fractional day of year) to a Date. Years 57–99 are 19xx. */
export function tleEpochToDate(year2: number, day: number): Date {
  const year = year2 < 57 ? 2000 + year2 : 1900 + year2;
  const ms = Date.UTC(year, 0, 1) + (day - 1) * 86400000;
  return new Date(Math.round(ms));
}

/**
 * Split pasted text into an optional name line and the two element lines.
 * Accepts 2-line (TLE) and 3-line (3LE, with a "0 " prefixed or bare name) input.
 */
export function splitTleText(text: string): { name: string | null; line1: string; line2: string } {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+$/, ''))
    .filter((l) => l.trim() !== '');
  const i1 = lines.findIndex((l) => l.startsWith('1 '));
  if (i1 < 0 || i1 + 1 >= lines.length || !lines[i1 + 1].startsWith('2 ')) {
    throw new TleError('Expected two lines starting with "1 " and "2 " (optionally after a name line).');
  }
  let name: string | null = null;
  if (i1 > 0) {
    name = lines[i1 - 1].trim().replace(/^0 /, '').trim() || null;
  }
  return { name, line1: lines[i1], line2: lines[i1 + 1] };
}

export function parseTle(text: string): ParsedTle {
  const { name, line1, line2 } = splitTleText(text);
  const warnings: string[] = [];
  if (line1.length < 69 || line2.length < 69) {
    throw new TleError(
      `Each element line must be 69 characters long (got ${line1.length} and ${line2.length}).`,
    );
  }
  if (line1.length > 69 || line2.length > 69) warnings.push('Lines are longer than 69 characters; the extra characters were ignored.');
  const l1 = line1.slice(0, 69);
  const l2 = line2.slice(0, 69);

  const catalogRaw = l1.slice(2, 7);
  const catalogNumber = decodeCatalogNumber(catalogRaw);
  const cat2 = decodeCatalogNumber(l2.slice(2, 7));
  if (cat2 !== catalogNumber) warnings.push(`Line 1 and line 2 have different catalog numbers (${catalogNumber} vs ${cat2}).`);
  const alpha5 = /[A-Z]/.test(catalogRaw);

  const classification = l1.charAt(7);
  const intl = l1.slice(9, 17);
  const intlYear2 = intl.slice(0, 2).trim();
  const intlLaunch = intl.slice(2, 5).trim();
  const intlPiece = intl.slice(5).trim();
  let objectId = '';
  if (intlYear2 && intlLaunch) {
    const y = Number(intlYear2);
    objectId = `${y < 57 ? 2000 + y : 1900 + y}-${intlLaunch.padStart(3, '0')}${intlPiece}`;
  }
  const epochYear = parseNum(l1.slice(18, 20), 'epoch year');
  const epochDay = parseNum(l1.slice(20, 32), 'epoch day');
  const epoch = tleEpochToDate(epochYear, epochDay);
  const meanMotionDot = parseNum(l1.slice(33, 43), 'first derivative of mean motion') * 2;
  const meanMotionDdot = parseExpField(l1.slice(44, 52)) * 6;
  const bstar = parseExpField(l1.slice(53, 61));
  const ephemerisType = Number(l1.charAt(62).trim() || '0');
  const elementSetNo = Number(l1.slice(64, 68).trim() || '0');

  const inclination = parseNum(l2.slice(8, 16), 'inclination');
  const raan = parseNum(l2.slice(17, 25), 'right ascension of the ascending node');
  const eccentricity = Number(`0.${l2.slice(26, 33).trim()}`);
  const argPerigee = parseNum(l2.slice(34, 42), 'argument of perigee');
  const meanAnomaly = parseNum(l2.slice(43, 51), 'mean anomaly');
  const meanMotion = parseNum(l2.slice(52, 63), 'mean motion');
  const revAtEpoch = Number(l2.slice(63, 68).trim() || '0');

  const checksums = { line1: checkLine(l1), line2: checkLine(l2) };
  if (!checksums.line1.ok) warnings.push(`Line 1 checksum is ${checksums.line1.actual ?? '?'} but the digits add up to ${checksums.line1.expected}: the line may be mistyped.`);
  if (!checksums.line2.ok) warnings.push(`Line 2 checksum is ${checksums.line2.actual ?? '?'} but the digits add up to ${checksums.line2.expected}: the line may be mistyped.`);

  const f = (key: string, label: string, line: 0 | 1 | 2, raw: string, value: string, help: string): TleField => ({ key, label, line, raw, value, help });
  const fields: TleField[] = [
    ...(name ? [f('name', 'Name', 0, name, name, 'The object name (the "0" line of a 3LE). Not part of the orbit itself.')] : []),
    f('catalog', 'Catalog number', 1, catalogRaw, alpha5 ? `${catalogNumber} (Alpha-5 "${catalogRaw}")` : String(catalogNumber),
      'The NORAD / US Space Force catalog id, unique per object. Five characters: plain digits go up to 99999; Alpha-5 swaps the first digit for a letter to reach 339999.'),
    f('classification', 'Classification', 1, classification, classification === 'U' ? 'U (unclassified)' : classification,
      'U = unclassified. Public element sets are always U.'),
    f('intl', 'International designator', 1, intl, objectId || '—',
      'COSPAR id: launch year, the launch number that year, and a letter for the piece (A is usually the main payload).'),
    f('epoch', 'Epoch', 1, l1.slice(18, 32), epoch.toISOString().replace('.000Z', 'Z'),
      'The moment these elements describe: a 2-digit year plus the day of the year with a fraction. The prediction is best near this time and drifts away from it.'),
    f('ndot', 'Mean motion, 1st derivative', 1, l1.slice(33, 43), `${meanMotionDot.toExponential(4)} rev/day²`,
      'How fast the orbit speeds up from drag (the field stores half the value). SGP4 itself ignores it; it was used by older models.'),
    f('nddot', 'Mean motion, 2nd derivative', 1, l1.slice(44, 52), `${meanMotionDdot.toExponential(4)} rev/day³`,
      'The next term of that slow-down (stored divided by 6). Usually zero; SGP4 ignores it too.'),
    f('bstar', 'B* drag term', 1, l1.slice(53, 61), `${bstar.toExponential(4)} 1/Earth radii`,
      'How strongly atmospheric drag slows this object, folded into one number SGP4 uses. Bigger means more drag (light, large, or low objects).'),
    f('ephtype', 'Ephemeris type', 1, l1.charAt(62), String(ephemerisType),
      'Which model the elements are meant for. 0 means SGP4/SDP4, the model public data is made for.'),
    f('elset', 'Element set number', 1, l1.slice(64, 68), String(elementSetNo),
      'A running counter of element sets for this object. Not reliable as a version number.'),
    f('check1', 'Line 1 checksum', 1, l1.charAt(68), checksums.line1.ok ? `${checksums.line1.actual} ✓` : `${checksums.line1.actual ?? '?'} ✗ (expected ${checksums.line1.expected})`,
      'Sum of all digits on the line (a minus sign counts as 1), modulo 10. Catches typos from the punch-card days.'),
    f('inclination', 'Inclination', 2, l2.slice(8, 16), `${inclination.toFixed(4)}°`,
      'Tilt of the orbit relative to the equator. 0° circles the equator, 90° passes over the poles, above 90° goes "backwards" (retrograde).'),
    f('raan', 'Right ascension of ascending node', 2, l2.slice(17, 25), `${raan.toFixed(4)}°`,
      'Where (measured among the stars) the orbit crosses the equator going north. Together with inclination it fixes the orbit plane.'),
    f('ecc', 'Eccentricity', 2, l2.slice(26, 33), eccentricity.toFixed(7),
      'How stretched the orbit is: 0 is a circle, close to 1 a long thin ellipse. The decimal point is implied.'),
    f('argp', 'Argument of perigee', 2, l2.slice(34, 42), `${argPerigee.toFixed(4)}°`,
      'Where along the orbit the lowest point (perigee) sits, measured from the ascending node.'),
    f('ma', 'Mean anomaly', 2, l2.slice(43, 51), `${meanAnomaly.toFixed(4)}°`,
      'Where the object was on its orbit at the epoch, as an angle from perigee (averaged, so it grows evenly with time).'),
    f('mm', 'Mean motion', 2, l2.slice(52, 63), `${meanMotion.toFixed(8)} rev/day`,
      'Orbits per day. It sets the size of the orbit: the ISS does about 15.5, GPS about 2, a geostationary satellite 1.'),
    f('rev', 'Revolution number', 2, l2.slice(63, 68), String(revAtEpoch),
      'How many orbits the object had completed at the epoch. It wraps around after 99999.'),
    f('check2', 'Line 2 checksum', 2, l2.charAt(68), checksums.line2.ok ? `${checksums.line2.actual} ✓` : `${checksums.line2.actual ?? '?'} ✗ (expected ${checksums.line2.expected})`,
      'Same digit-sum check as line 1.'),
  ];

  return {
    name, line1: l1, line2: l2, catalogNumber, catalogRaw, alpha5, classification,
    intlDesignator: intl.trim(), objectId, epoch, epochYear, epochDay, meanMotionDot, meanMotionDdot,
    bstar, ephemerisType, elementSetNo, inclination, raan, eccentricity, argPerigee, meanAnomaly,
    meanMotion, revAtEpoch, checksums, fields, warnings,
  };
}

// ---------------------------------------------------------------------------------------------
// Writing TLEs (used to show an OMM record in the classic format, for teaching).

export interface TleSource {
  name?: string;
  catalogNumber: number;
  classification?: string;
  objectId?: string; // COSPAR, e.g. 1998-067A
  epoch: Date;
  meanMotionDot: number; // rev/day^2
  meanMotionDdot: number; // rev/day^3
  bstar: number;
  elementSetNo?: number;
  inclination: number;
  raan: number;
  eccentricity: number;
  argPerigee: number;
  meanAnomaly: number;
  meanMotion: number;
  revAtEpoch?: number;
}

/** Format a number in the TLE "assumed decimal point" notation: 0.11563e-4 → " 11563-4". */
export function formatExpField(v: number): string {
  if (v === 0 || !Number.isFinite(v)) return ' 00000+0';
  const sign = v < 0 ? '-' : ' ';
  let a = Math.abs(v);
  let e = Math.floor(Math.log10(a)) + 1; // a = m × 10^e with m in [0.1, 1)
  let digits = Math.round((a / 10 ** e) * 1e5);
  if (digits >= 100000) {
    digits = 10000;
    e += 1;
  }
  if (e > 9 || e < -9) return ' 00000+0';
  a = digits;
  return `${sign}${String(a).padStart(5, '0')}${e < 0 ? '-' : '+'}${Math.abs(e)}`;
}

function fmtAngle(v: number): string {
  return v.toFixed(4).padStart(8, ' ');
}

function epochField(d: Date): string {
  const y = d.getUTCFullYear();
  const start = Date.UTC(y, 0, 1);
  const day = (d.getTime() - start) / 86400000 + 1;
  const [int, frac] = day.toFixed(8).split('.');
  return `${String(y % 100).padStart(2, '0')}${int.padStart(3, '0')}.${frac}`;
}

function withChecksum(line68: string): string {
  return line68 + String(tleChecksum(line68));
}

export function formatTle(s: TleSource): { line1: string; line2: string; text: string } {
  const cat = encodeCatalogNumber(s.catalogNumber);
  let intl = '';
  const m = /^(\d{4})-(\d{3})([A-Z]{0,3})$/.exec(s.objectId ?? '');
  if (m) intl = `${m[1].slice(2)}${m[2]}${m[3]}`;
  const ndot = s.meanMotionDot / 2;
  const ndotStr = `${ndot < 0 ? '-' : ' '}${Math.abs(ndot).toFixed(8).replace(/^0/, '')}`;
  const l1 =
    `1 ${cat}${s.classification ?? 'U'} ${intl.padEnd(8, ' ')} ${epochField(s.epoch)} ${ndotStr} ` +
    `${formatExpField(s.meanMotionDdot / 6)} ${formatExpField(s.bstar)} 0 ${String((s.elementSetNo ?? 999) % 10000).padStart(4, ' ')}`;
  const ecc = Math.round(s.eccentricity * 1e7);
  const l2 =
    `2 ${cat} ${fmtAngle(s.inclination)} ${fmtAngle(s.raan)} ${String(Math.min(ecc, 9999999)).padStart(7, '0')} ` +
    `${fmtAngle(s.argPerigee)} ${fmtAngle(s.meanAnomaly)} ${s.meanMotion.toFixed(8).padStart(11, ' ')}${String((s.revAtEpoch ?? 0) % 100000).padStart(5, ' ')}`;
  const line1 = withChecksum(l1);
  const line2 = withChecksum(l2);
  const text = `${s.name ? `${s.name}\n` : ''}${line1}\n${line2}`;
  return { line1, line2, text };
}
