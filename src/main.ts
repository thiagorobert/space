import './style.css';
import type { OMMJsonObject } from './sat';
import { CelestrakClient, CelestrakError, parseQuery, type GpResult, type Query, type StorageLike } from './celestrak';
import { EXPLAINERS, ISS_1998_TLE, PRESETS, type Preset } from './content';
import { asTle, ElementsError, fromOmm, parseElements, type DisplayField, type ElementSet } from './elements';
import { OrbitMap, type MapMode } from './map';
import { CLASS_INFO, formatPeriod, formatSummary, summarizeOrbit, TAG_INFO } from './orbit';
import { corridor, groundTrack, subPoint, type CorridorSample, type SubPoint } from './track';

// ---------- small DOM helpers ----------
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> & Record<string, unknown> = {}, ...kids: (Node | string | null)[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith('data-') || k.startsWith('aria-') || k === 'role') el.setAttribute(k, String(v));
    else (el as unknown as Record<string, unknown>)[k] = v;
  }
  for (const kid of kids) if (kid !== null) el.append(kid);
  return el;
}

function safeStorage(): StorageLike {
  try {
    const k = '__orbits_probe__';
    localStorage.setItem(k, '1');
    localStorage.removeItem(k);
    return localStorage;
  } catch {
    const m = new Map<string, string>();
    return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) };
  }
}

const client = new CelestrakClient({ fetch: (...a) => window.fetch(...a), storage: safeStorage(), now: () => Date.now() });

// ---------- state ----------
type Source = { kind: 'celestrak'; fetchedAt: number; fromCache: boolean; stale?: string } | { kind: 'paste' };

interface State {
  es: ElementSet | null;
  source: Source | null;
  timeMode: 'now' | 'epoch';
  /** For epoch mode: real time when the clock started, so it runs forward from the epoch. */
  clockStart: number;
  corridorOn: boolean;
  corridorAngle: number;
  mode: MapMode;
  track: { past: SubPoint[]; future: SubPoint[]; corridor: CorridorSample[] | null; at: number } | null;
}

const state: State = { es: null, source: null, timeMode: 'now', clockStart: Date.now(), corridorOn: true, corridorAngle: 35, mode: 'map', track: null };

const map = new OrbitMap($<HTMLCanvasElement>('map'), $('canvas-wrap'));

function simTime(): Date {
  if (state.timeMode === 'now' || !state.es) return new Date();
  return new Date(state.es.epoch.getTime() + (Date.now() - state.clockStart));
}

// ---------- formatting ----------
const fmtUtc = (d: Date) => d.toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
function ago(ms: number): string {
  const s = Math.abs(ms) / 1000;
  const dir = ms >= 0 ? 'ago' : 'from now';
  if (s < 90) return `${Math.round(s)} s ${dir}`;
  if (s < 5400) return `${Math.round(s / 60)} min ${dir}`;
  if (s < 2 * 86400) return `${(s / 3600).toFixed(1)} h ${dir}`;
  if (s < 2 * 365 * 86400) return `${Math.round(s / 86400)} days ${dir}`;
  return `${(s / (365.25 * 86400)).toFixed(1)} years ${dir}`;
}
const fmtLat = (v: number) => `${Math.abs(v).toFixed(2)}° ${v >= 0 ? 'N' : 'S'}`;
const fmtLon = (v: number) => `${Math.abs(v).toFixed(2)}° ${v >= 0 ? 'E' : 'W'}`;

// ---------- notices ----------
function notice(msg: string | null, kind: 'info' | 'warn' = 'info'): void {
  const n = $('notice');
  n.hidden = !msg;
  n.textContent = msg ?? '';
  n.dataset.kind = kind;
}

// ---------- presets & search ----------
function renderPresets(): void {
  const wrap = $('presets');
  for (const p of PRESETS) {
    const b = h('button', { type: 'button', className: 'chip', title: p.why, 'data-preset': p.id }, p.label);
    b.addEventListener('click', () => void pickPreset(p));
    wrap.append(b);
  }
}

function markPreset(id: string | null): void {
  for (const b of document.querySelectorAll<HTMLButtonElement>('#presets .chip')) {
    b.setAttribute('aria-pressed', String(b.dataset.preset === id));
  }
}

async function pickPreset(p: Preset): Promise<void> {
  markPreset(p.id);
  $('results').hidden = true;
  if (p.catnr === null) {
    showNoData(p);
    return;
  }
  await lookupAndShow({ kind: 'CATNR', value: p.catnr }, p.id);
}

function showNoData(p: Preset): void {
  // Nothing to propagate: clear the map and the decoder rather than leave the last object up.
  state.es = null;
  state.source = null;
  state.track = null;
  history.replaceState(null, '', location.pathname);
  $('sat-name').textContent = `${p.label}: no public elements`;
  $('timemode').hidden = true;
  for (const id of ['r-time', 'r-lat', 'r-lon', 'r-alt', 'r-speed']) $(id).textContent = '—';
  map.setData({ past: [], future: [], corridor: null, position: null, label: '' });
  $('summary').replaceChildren(h('p', {}, p.noData ?? 'No public element set.'));
  for (const id of ['warnings', 'tle-view']) $(id).replaceChildren();
  $('fields').querySelector('tbody')!.replaceChildren();
  $('omm-json').textContent = '';
  notice(p.noData ?? 'No public element set.', 'info');
}

let busy = false;
async function lookupAndShow(q: Query, presetId: string | null = null): Promise<void> {
  if (busy) return;
  busy = true;
  document.body.classList.add('loading');
  try {
    const r = await client.lookup(q);
    handleResult(r, presetId);
  } catch (e) {
    if (e instanceof CelestrakError) {
      notice(e.notFound ? `CelesTrak has no GP data for “${String(q.value)}”. Check the spelling or the id.` : e.message, 'warn');
    } else {
      notice(`Something went wrong: ${(e as Error).message}`, 'warn');
    }
  } finally {
    busy = false;
    document.body.classList.remove('loading');
  }
}

function handleResult(r: GpResult, presetId: string | null): void {
  const recs = r.records;
  const src: Source = { kind: 'celestrak', fetchedAt: r.fetchedAt, fromCache: r.fromCache, stale: r.stale };
  if (recs.length === 1) {
    $('results').hidden = true;
    showRecord(recs[0], src, presetId);
    return;
  }
  notice(null);
  const box = $('results');
  box.replaceChildren();
  box.hidden = false;
  const shown = recs.slice(0, 40);
  box.append(h('p', { className: 'muted' }, `${recs.length} matches${recs.length > shown.length ? `, showing the first ${shown.length}` : ''}. Pick one:`));
  const list = h('ul', { className: 'result-list' });
  for (const rec of shown) {
    const b = h('button', { type: 'button', className: 'chip' }, `${String(rec.OBJECT_NAME)} · ${String(rec.NORAD_CAT_ID)}`);
    b.addEventListener('click', () => {
      box.hidden = true;
      showRecord(rec, src, null);
    });
    list.append(h('li', {}, b));
  }
  box.append(list);
  if (r.stale) notice(`Showing cached data: ${r.stale}`, 'warn');
}

function showRecord(rec: OMMJsonObject, src: Source, presetId: string | null): void {
  try {
    const es = fromOmm(rec);
    show(es, src);
    markPreset(presetId ?? PRESETS.find((p) => p.catnr === es.noradId)?.id ?? null);
    history.replaceState(null, '', `#catnr=${es.noradId}`);
  } catch (e) {
    notice(`This record can't be used: ${(e as Error).message}`, 'warn');
  }
}

// ---------- showing an element set ----------
function show(es: ElementSet, src: Source): void {
  state.es = es;
  state.source = src;
  state.track = null;
  state.clockStart = Date.now();
  const now = new Date();
  const farFromEpoch = Math.abs(now.getTime() - es.epoch.getTime()) > 60 * 86400000;
  state.timeMode = farFromEpoch || !subPoint(es.satrec, now) ? 'epoch' : 'now';
  $('sat-name').textContent = es.name;
  map.recentre();

  const tm = $('timemode');
  if (state.timeMode === 'epoch') {
    tm.hidden = false;
    tm.textContent = `These elements are from ${fmtUtc(es.epoch)}, too far from today to predict where the object is now. The clock runs from their epoch instead.`;
  } else tm.hidden = true;

  const msgs: string[] = [];
  if (src.kind === 'celestrak' && src.stale) msgs.push(`Showing cached data: ${src.stale}`);
  const ageDays = (now.getTime() - es.epoch.getTime()) / 86400000;
  if (state.timeMode === 'now' && ageDays > 7) msgs.push(`These elements are ${Math.round(ageDays)} days old; the position may be off by tens of kilometres or more.`);
  else if (state.timeMode === 'now' && ageDays > 3) msgs.push(`These elements are ${ageDays.toFixed(1)} days old; expect the position to drift by kilometres.`);
  notice(msgs.length ? msgs.join(' ') : null, msgs.length ? 'warn' : 'info');

  renderDecoder(es);
  tick(true);
}

function renderStatus(): void {
  const es = state.es;
  const s = $('status');
  if (!es) {
    s.textContent = '';
    return;
  }
  const parts: string[] = [`NORAD ${es.noradId}`];
  if (es.objectId) parts.push(es.objectId);
  parts.push(`epoch ${fmtUtc(es.epoch)} (${ago(Date.now() - es.epoch.getTime())})`);
  const src = state.source;
  if (src?.kind === 'celestrak') parts.push(`CelesTrak data fetched ${ago(Date.now() - src.fetchedAt)}${src.fromCache ? ', cached' : ''}`);
  else if (src?.kind === 'paste') parts.push('pasted elements');
  s.textContent = parts.join(' · ');
}

let tipSeq = 0;
function term(f: DisplayField): HTMLElement {
  const id = `tip-${++tipSeq}`;
  return h(
    'span',
    { className: 'term-wrap' },
    h('button', { type: 'button', className: 'term', 'aria-describedby': id }, f.label),
    h('span', { role: 'tooltip', id, className: 'tip' }, f.help),
  );
}

function renderDecoder(es: ElementSet): void {
  const s = summarizeOrbit(es);
  const cls = CLASS_INFO[s.orbitClass];
  const summary = $('summary');
  summary.replaceChildren(
    h('p', { className: 'big' }, formatSummary(s)),
    h(
      'dl',
      { className: 'facts' },
      h('div', {}, h('dt', {}, 'Perigee'), h('dd', {}, `${Math.round(s.perigeeAltKm).toLocaleString('en-US')} km`)),
      h('div', {}, h('dt', {}, 'Apogee'), h('dd', {}, `${Math.round(s.apogeeAltKm).toLocaleString('en-US')} km`)),
      h('div', {}, h('dt', {}, 'Inclination'), h('dd', {}, `${s.inclination.toFixed(2)}°`)),
      h('div', {}, h('dt', {}, 'Period'), h('dd', {}, formatPeriod(s.periodMin))),
      h('div', {}, h('dt', {}, 'Eccentricity'), h('dd', {}, s.eccentricity.toFixed(5))),
    ),
    h(
      'p',
      { className: 'class-line' },
      h('span', { className: 'badge', 'data-testid': 'orbit-class' }, s.orbitClass),
      ...s.tags.map((t) => h('span', { className: 'badge tag', title: TAG_INFO[t] }, t)),
      ` ${cls.name}. ${cls.text}`,
    ),
    ...s.tags.map((t) => h('p', { className: 'muted small' }, `${t[0].toUpperCase()}${t.slice(1)}: ${TAG_INFO[t]}`)),
    h('p', { className: 'muted small' }, 'Altitudes are above the equatorial radius (6,378 km); the 2022 tool quoted distances from Earth’s centre, e.g. 6555 × 6722 km for the ISS.'),
  );

  const w = $('warnings');
  w.replaceChildren(...es.warnings.map((m) => h('p', { className: 'warn' }, m)));

  // The classic TLE: pasted, or written from the OMM record for teaching.
  const tle = asTle(es);
  const tv = $('tle-view');
  if (tle) {
    tv.replaceChildren(
      h('p', { className: 'muted small' }, es.tle ? `As pasted (${es.format}):` : 'The same elements written as a TLE (Orbits itself uses the OMM JSON below):'),
      h('pre', { className: 'tle', 'aria-label': 'Two-line element set' }, tle.name ? `${tle.name}\n` : '', `${tle.line1}\n${tle.line2}`),
    );
  } else {
    tv.replaceChildren(h('p', { className: 'muted small' }, `Catalog number ${es.noradId} doesn't fit in a TLE, even with Alpha-5. OMM only.`));
  }

  const fields = tle ? tle.fields : es.fields;
  const tbody = $('fields').querySelector('tbody')!;
  tbody.replaceChildren(
    ...fields.map((f) =>
      h('tr', { 'data-key': f.key }, h('th', { scope: 'row' }, term(f)), h('td', {}, h('code', {}, f.value))),
    ),
  );
  $('omm-json').textContent = JSON.stringify(es.omm, null, 2);
}

// ---------- live loop ----------
function computeTrack(es: ElementSet, t: Date): NonNullable<State['track']> {
  const periodMs = Math.min((1440 / es.meanMotion) * 60000, 3 * 86400000);
  const steps = 180;
  const past = groundTrack(es.satrec, new Date(t.getTime() - periodMs), t, steps);
  const future = groundTrack(es.satrec, t, new Date(t.getTime() + periodMs), steps);
  const cor = state.corridorOn ? corridor(es.satrec, t, new Date(t.getTime() + periodMs), 240, state.corridorAngle) : null;
  return { past, future, corridor: cor, at: t.getTime() };
}

function tick(forceTrack = false): void {
  renderStatus();
  const es = state.es;
  if (!es) return;
  const t = simTime();
  const pos = subPoint(es.satrec, t);
  if (forceTrack || !state.track || Math.abs(t.getTime() - state.track.at) > 30000) state.track = computeTrack(es, t);
  $('r-time').textContent = t.toISOString().replace('T', ' ').slice(0, 19);
  if (pos) {
    $('r-lat').textContent = fmtLat(pos.lat);
    $('r-lon').textContent = fmtLon(pos.lon);
    $('r-alt').textContent = `${Math.round(pos.altKm).toLocaleString('en-US')} km`;
    $('r-speed').textContent = `${pos.speedKmS.toFixed(2)} km/s`;
  } else {
    for (const id of ['r-lat', 'r-lon', 'r-alt', 'r-speed']) $(id).textContent = '—';
  }
  map.setData({ ...state.track, position: pos, label: es.name });
}

// ---------- controls ----------
function wireControls(): void {
  $<HTMLFormElement>('search').addEventListener('submit', (e) => {
    e.preventDefault();
    const raw = $<HTMLInputElement>('q').value;
    const q = parseQuery(raw);
    if (!q) {
      notice('Type at least 3 letters of a name, a NORAD catalog number or an international designator like 1998-067A.', 'warn');
      return;
    }
    markPreset(null);
    void lookupAndShow(q);
  });

  for (const b of document.querySelectorAll<HTMLButtonElement>('.view-toggle button')) {
    b.addEventListener('click', () => {
      state.mode = b.dataset.mode as MapMode;
      for (const o of document.querySelectorAll<HTMLButtonElement>('.view-toggle button')) o.setAttribute('aria-checked', String(o === b));
      map.setMode(state.mode);
    });
  }

  const on = $<HTMLInputElement>('corridor-on');
  const angle = $<HTMLInputElement>('corridor-angle');
  const out = $<HTMLOutputElement>('corridor-out');
  let pending = 0;
  const update = () => {
    state.corridorOn = on.checked;
    state.corridorAngle = Number(angle.value);
    out.textContent = `${angle.value}°`;
    angle.disabled = !on.checked;
    cancelAnimationFrame(pending);
    pending = requestAnimationFrame(() => tick(true));
  };
  on.addEventListener('change', update);
  angle.addEventListener('input', update);

  const ta = $<HTMLTextAreaElement>('paste-text');
  const err = $('paste-error');
  const decode = () => {
    err.textContent = '';
    try {
      const es = parseElements(ta.value);
      markPreset(null);
      history.replaceState(null, '', location.pathname);
      show(es, { kind: 'paste' });
      $('viewer').scrollIntoView({ block: 'start' });
    } catch (e) {
      err.textContent = e instanceof ElementsError ? e.message : `Couldn't read that: ${(e as Error).message}`;
    }
  };
  $<HTMLFormElement>('paste').addEventListener('submit', (e) => {
    e.preventDefault();
    decode();
  });
  $('paste-example').addEventListener('click', () => {
    ta.value = ISS_1998_TLE;
    decode();
  });
}

function renderExplainers(): void {
  $('explainers').replaceChildren(
    ...EXPLAINERS.map((x) =>
      h(
        'article',
        { className: 'card', id: `learn-${x.id}` },
        h('h3', {}, x.title),
        ...x.body.map((p) => h('p', {}, p)),
        x.links.length ? h('p', { className: 'links' }, ...x.links.flatMap((l, i) => [i ? ' · ' : '', h('a', { href: l.href }, `${l.text} →`)])) : null,
      ),
    ),
  );
}

// ---------- start ----------
function initialQuery(): { q: Query; preset: string | null } {
  const m = /catnr=(\d+)/.exec(location.hash);
  if (m) return { q: { kind: 'CATNR', value: Number(m[1]) }, preset: null };
  return { q: { kind: 'CATNR', value: 25544 }, preset: 'iss' };
}

renderPresets();
renderExplainers();
wireControls();
setInterval(() => tick(), 1000);
const init = initialQuery();
markPreset(init.preset);
void lookupAndShow(init.q, init.preset).then(() => {
  if (!state.es) {
    // Offline or CelesTrak unavailable on first visit: fall back to the 2022 example.
    const why = $('notice').textContent;
    const ta = $<HTMLTextAreaElement>('paste-text');
    ta.value = ISS_1998_TLE;
    show(parseElements(ISS_1998_TLE), { kind: 'paste' });
    notice(`${why ? `${why} ` : ''}Showing the ISS element set from the 2022 blog post instead.`, 'warn');
  }
});

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => undefined);
  });
}
