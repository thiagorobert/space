import { describe, expect, it } from 'vitest';
import { sgp4, twoline2satrec } from '../src/sat';
import { ISS_1998_TLE } from '../src/content';
import { asTle, fromOmm } from '../src/elements';
import iss from '../e2e/fixtures/25544.json';
import type { OMMJsonObject } from '../src/sat';

// Reference values from python-sgp4 2.x (Vallado's C++ SGP4, WGS72, opsmode "i").
type Vec = [number, number, number];
function check(l1: string, l2: string, cases: [number, Vec, Vec][]) {
  const rec = twoline2satrec(l1, l2);
  for (const [t, r, v] of cases) {
    const pv = sgp4(rec, t);
    expect(pv).not.toBeNull();
    const p = pv!.position;
    const vel = pv!.velocity;
    expect(p.x).toBeCloseTo(r[0], 4);
    expect(p.y).toBeCloseTo(r[1], 4);
    expect(p.z).toBeCloseTo(r[2], 4);
    expect(vel.x).toBeCloseTo(v[0], 7);
    expect(vel.y).toBeCloseTo(v[1], 7);
    expect(vel.z).toBeCloseTo(v[2], 7);
  }
}

describe('SGP4 known vectors', () => {
  it('Vallado test case 00005 (SGP4 verification set)', () => {
    check(
      '1 00005U 58002B   00179.78495062  .00000023  00000-0  28098-4 0  4753',
      '2 00005  34.2682 348.7242 1859667 331.7664  19.3264 10.82419157413667',
      [
        [0, [7022.465293, -1400.082968, 0.039952], [1.893841015, 6.405893759, 4.53480725]],
        [360, [-7154.031202, -3783.176825, -3536.194123], [4.741887409, -4.151817765, -2.093935425]],
      ],
    );
  });

  it('the ISS from the 2022 "Two Line Element Set" post', () => {
    const [, l1, l2] = ISS_1998_TLE.split('\n');
    check(l1, l2, [
      [0, [-1248.566492, -3889.141053, 5118.088846], [7.607692326, -1.897920808, 0.412138364]],
      [90, [-1113.763644, -3920.772762, 5125.054844], [7.631456326, -1.827912927, 0.261386747]],
      [1440, [902.565343, -4305.697967, 4856.614666], [7.565556229, -0.68465152, -1.966523306]],
    ]);
  });

  it('OMM and the TLE written from it propagate to the same place', () => {
    const omm = fromOmm((iss as OMMJsonObject[])[0]);
    const tle = asTle(omm);
    expect(tle).not.toBeNull();
    const fromText = twoline2satrec(tle!.line1, tle!.line2);
    for (const t of [0, 45, 720]) {
      const a = sgp4(omm.satrec, t)!.position;
      const b = sgp4(fromText, t)!.position;
      // TLE fields are rounded (4 decimals for angles), so allow a few tens of metres.
      expect(Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)).toBeLessThan(0.1);
    }
  });
});
