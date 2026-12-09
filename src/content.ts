// Presets and explainer copy. The explainers link back to the 2022 blog posts.

export const BLOG = 'https://blog.thiago.pub';

export interface Preset {
  id: string;
  label: string;
  /** NORAD catalog number to look up on CelesTrak, or null when no GP data is published. */
  catnr: number | null;
  why: string;
  /** For objects without public GP data: what we can still say, and why. */
  noData?: string;
}

export const PRESETS: Preset[] = [
  { id: 'iss', label: 'ISS', catnr: 25544, why: 'Low Earth orbit, crewed, about 420 km up.' },
  { id: 'hubble', label: 'Hubble', catnr: 20580, why: 'Low Earth orbit, 28.5° inclination.' },
  { id: 'tiangong', label: 'Tiangong', catnr: 48274, why: 'China’s space station (the Tianhe core module).' },
  { id: 'starlink', label: 'Starlink', catnr: 45098, why: 'One of thousands in the Starlink constellation.' },
  { id: 'gps', label: 'GPS', catnr: 24876, why: 'Medium Earth orbit, semi-synchronous: two laps a day.' },
  { id: 'directv10', label: 'DIRECTV 10', catnr: 31862, why: 'Geostationary: it hangs over one spot.' },
  {
    id: 'tess',
    label: 'TESS',
    catnr: null,
    why: 'High Earth orbit, lunar resonant.',
    noData:
      'CelesTrak publishes no GP element set for TESS (NORAD 43435), so there is nothing to propagate. Its catalog entry still tells the story: perigee about 119,000 km, apogee about 364,000 km (close to the Moon’s distance), 56° inclination and a period of about 14 days, two laps for every lunar month. That puts it in High Earth orbit, entirely above the geostationary belt; it was the 2022 “Orbits” post’s example of one.',
  },
  { id: 'fengyun', label: 'FENGYUN 1C', catnr: 25730, why: 'Polar, sun-synchronous weather satellite, destroyed in a 2007 ASAT test.' },
  { id: 'molniya', label: 'Molniya', catnr: 21426, why: 'MOLNIYA 1-81: a 12-hour, very elliptical orbit.' },
];

/** The ISS element set from the 2022 "Two Line Element Set" post (a 1998 epoch). */
export const ISS_1998_TLE = `ISS (ZARYA)
1 25544U 98067A   98324.28472222 -.00003657  11563-4  00000+0 0  9996
2 25544 051.5908 168.3788 0125362 086.4185 359.7454 16.05064833    05`;

export interface Explainer {
  id: string;
  title: string;
  body: string[];
  links: { href: string; text: string }[];
}

export const EXPLAINERS: Explainer[] = [
  {
    id: 'tle',
    title: 'What is a TLE?',
    body: [
      'A two-line element set packs an orbit into two 69-character lines, a format from the punch-card era that the space industry still uses. It holds mean orbital elements (size, shape, tilt, orientation, where the object was at a given moment) plus a drag term, all tuned for one model: SGP4.',
      'Paste one in the decoder above and hover any field to see what it means. Feed the same numbers to a different model and you get the wrong answer: the elements are SGP4’s averages, not a snapshot of position.',
    ],
    links: [{ href: `${BLOG}/2022/01/17/two-line-element-set.html`, text: '2022: Two Line Element Set' }],
  },
  {
    id: 'alpha5',
    title: '2026: the catalog ran out of numbers',
    body: [
      'A TLE has five characters for the catalog number, so plain digits stop at 99999. CelesTrak reports the catalog crossed that line on 11 July 2026. The stopgap, Alpha-5, swaps the first digit for a letter (A = 10 … Z = 33, skipping I and O), stretching the field to 339999, but plenty of old software can’t read it, and CelesTrak publishes objects numbered 100000 and up only in the newer formats.',
      'That newer format is the CCSDS Orbit Mean-elements Message (OMM), in JSON, XML or CSV. Orbits asks CelesTrak for OMM JSON and uses it internally. The TLE box still works, Alpha-5 included, because TLEs are the best way to learn what the numbers mean.',
    ],
    links: [{ href: 'https://celestrak.org/NORAD/documentation/gp-data-formats.php', text: 'CelesTrak: A New Way to Obtain GP Data' }],
  },
  {
    id: 'orbits',
    title: 'Orbit types',
    body: [
      'Low Earth orbit (below about 2,000 km) is where most satellites live. GPS sits in medium Earth orbit, about 20,000 km up, going around twice a day. Geostationary satellites, 35,786 km over the equator, take exactly one sidereal day, so they appear to stand still. Molniya orbits are stretched and tilted 63.4° so a satellite lingers over the far north. Polar and sun-synchronous orbits pass over the poles and cross each latitude at the same local time.',
      'Try the presets: each one is a different kind of orbit, the same cast as the 2022 post.',
    ],
    links: [{ href: `${BLOG}/2022/01/25/orbits.html`, text: '2022: Orbits' }],
  },
  {
    id: 'corridor',
    title: 'The ground corridor',
    body: [
      'Point a sensor straight down and tilt it sideways by an angle: as the satellite moves, the two edges sweep a corridor along the ground track. In 2022 this took Orekit’s Track_Corridor example running in a Docker image on AWS; here the same geometry (the nadir and cross-track directions, intersected with the WGS84 ellipsoid) runs in your browser.',
      'The default half-angle is 35°, as in the 2022 plot. Past a certain angle the sensor looks beyond the horizon, so the corridor stops at the limb.',
    ],
    links: [
      { href: `${BLOG}/2022/01/28/orekit.html#corridor`, text: '2022: Orekit' },
      { href: `${BLOG}/2022/01/30/corridor-plot.html`, text: '2022: Corridor Plot' },
    ],
  },
  {
    id: 'conjunctions',
    title: 'Conjunctions',
    body: [
      'A conjunction is a close approach between two objects in orbit. Operators exchange Conjunction Data Messages (CDMs) with the time of closest approach, the miss distance and a collision probability, and decide whether to move. With tens of thousands of tracked objects, mostly debris, keeping Earth’s orbit usable depends on this bookkeeping.',
    ],
    links: [{ href: `${BLOG}/2022/01/26/conjunction-data-message.html`, text: '2022: Conjunction Data Message' }],
  },
  {
    id: 'socrates',
    title: 'SOCRATES',
    body: [
      'CelesTrak’s SOCRATES screens the public catalog for close approaches a few times a day and publishes the closest ones. It runs on the same public element sets you see here, so it is a screening tool, not an operational one. A conjunctions view built on it is planned for a later version of Orbits.',
    ],
    links: [
      { href: `${BLOG}/2022/02/07/celestrak-socrates.html`, text: '2022: CelesTrak SOCRATES' },
      { href: 'https://celestrak.org/SOCRATES/', text: 'CelesTrak SOCRATES' },
    ],
  },
  {
    id: 'accuracy',
    title: 'How accurate is this?',
    body: [
      'Public element sets plus SGP4 are good to roughly a kilometre near the epoch and drift by kilometres per day after it, more for low, draggy objects. That’s why Orbits always shows the epoch and how old the data is. It’s plenty for watching where the ISS is; it is not for collision avoidance.',
    ],
    links: [],
  },
];
