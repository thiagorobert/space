// The parts of satellite.js Orbits uses. Importing the package root would also pull in its WASM
// bulk-propagation build (and a worker Vite can't bundle), so import the plain-JS modules directly.
export { twoline2satrec, json2satrec } from '../node_modules/satellite.js/dist/io.js';
export { propagate, sgp4, gstime } from '../node_modules/satellite.js/dist/propagation.js';
export { eciToEcf, eciToGeodetic } from '../node_modules/satellite.js/dist/transforms.js';
export type { OMMJsonObject } from '../node_modules/satellite.js/dist/common-types.js';
export type { SatRec } from '../node_modules/satellite.js/dist/propagation/SatRec.js';
