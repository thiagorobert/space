# Orbits

Satellites, orbits and ground corridors in your browser: <https://blog.thiago.pub/space/>

Pick a satellite (or paste a TLE, 3LE or OMM JSON) and Orbits decodes its element set, explains every field, classifies the orbit, and draws its live position, ground track and ground corridor on a map or a globe. Everything is computed client-side with SGP4 ([satellite.js](https://github.com/shashwatak/satellite-js)); element sets come from [CelesTrak](https://celestrak.org). No keys, no cookies, no trackers.

It's the 2022 "TLE tool" from [blog.thiago.pub](https://blog.thiago.pub/2022/01/21/functional-ui.html), rebuilt without servers.

## Develop

```sh
npm ci
npm run dev        # http://localhost:5173/space/
npm run typecheck && npm test
npm run build && npm run e2e   # Playwright against the /space/ build, CelesTrak mocked
npm run build && npm run screenshots -- out/   # review screenshots
```

## CelesTrak etiquette

The app only queries `https://celestrak.org/NORAD/elements/gp.php` for one object or name at a time with `FORMAT=json`, caches every answer in localStorage for 2 hours, never retries, and pauses after any non-200 response (30 s for "not found", 2 h otherwise; at most 5 errors per 2 h per visitor). It never downloads whole groups. See `src/celestrak.ts`.
