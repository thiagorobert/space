// Canvas map: equirectangular world map or a draggable orthographic globe (d3-geo).

import {
  geoArea,
  geoEquirectangular,
  geoGraticule10,
  geoOrthographic,
  geoPath,
  type GeoPermissibleObjects,
  type GeoProjection,
} from 'd3-geo';
import { feature } from 'topojson-client';
import type { Topology, GeometryCollection } from 'topojson-specification';
import land110 from 'world-atlas/land-110m.json';
import type { CorridorSample, SubPoint } from './track';

export type MapMode = 'map' | 'globe';

export interface MapData {
  past: SubPoint[];
  future: SubPoint[];
  corridor: CorridorSample[] | null;
  position: SubPoint | null;
  label: string;
}

const topo = land110 as unknown as Topology<{ land: GeometryCollection }>;
const LAND = feature(topo, topo.objects.land);
const GRATICULE = geoGraticule10();
const SPHERE = { type: 'Sphere' } as const;

type LonLat = [number, number];

function css(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

/** A ring d3 treats as the small polygon (clockwise on the sphere), not its complement. */
function smallRing(ring: LonLat[]): LonLat[] {
  const poly = { type: 'Polygon' as const, coordinates: [ring] };
  return geoArea(poly) > 2 * Math.PI ? [...ring].reverse() : ring;
}

export class OrbitMap {
  private ctx: CanvasRenderingContext2D;
  private mode: MapMode = 'map';
  private data: MapData | null = null;
  private rotation: [number, number] = [0, -20];
  private follow = true;
  private dragging: { x: number; y: number; rot: [number, number] } | null = null;
  private width = 0;
  private height = 0;
  private dpr = 1;

  constructor(
    private canvas: HTMLCanvasElement,
    private wrap: HTMLElement,
  ) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D is not available');
    this.ctx = ctx;
    new ResizeObserver(() => this.resize()).observe(wrap);
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => this.draw());
    canvas.addEventListener('pointerdown', (e) => {
      if (this.mode !== 'globe') return;
      canvas.setPointerCapture(e.pointerId);
      this.dragging = { x: e.clientX, y: e.clientY, rot: [...this.rotation] };
      this.follow = false;
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!this.dragging) return;
      const k = 180 / Math.max(200, this.width);
      this.rotation = [
        this.dragging.rot[0] + (e.clientX - this.dragging.x) * k,
        Math.max(-90, Math.min(90, this.dragging.rot[1] - (e.clientY - this.dragging.y) * k)),
      ];
      this.draw();
    });
    const end = () => (this.dragging = null);
    canvas.addEventListener('pointerup', end);
    canvas.addEventListener('pointercancel', end);
    canvas.addEventListener('dblclick', () => {
      this.follow = true;
      this.draw();
    });
    this.resize();
  }

  setMode(mode: MapMode): void {
    this.mode = mode;
    this.wrap.dataset.mode = mode;
    this.canvas.style.touchAction = mode === 'globe' ? 'none' : '';
    this.follow = true;
    this.resize();
  }

  setData(d: MapData): void {
    this.data = d;
    this.draw();
  }

  /** Re-centre the globe on the satellite (after a new object is picked). */
  recentre(): void {
    this.follow = true;
  }

  private resize(): void {
    const w = this.wrap.clientWidth;
    if (!w) return;
    const h = this.mode === 'map' ? Math.round(w / 2) : Math.min(w, 560);
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.width = w;
    this.height = h;
    this.canvas.width = Math.round(w * this.dpr);
    this.canvas.height = Math.round(h * this.dpr);
    this.canvas.style.width = `${w}px`;
    this.canvas.style.height = `${h}px`;
    this.draw();
  }

  private projection(): GeoProjection {
    const w = this.width;
    const h = this.height;
    if (this.mode === 'map') {
      return geoEquirectangular()
        .scale(w / (2 * Math.PI))
        .translate([w / 2, h / 2]);
    }
    const pos = this.data?.position;
    if (this.follow && pos) this.rotation = [-pos.lon, Math.max(-60, Math.min(60, -pos.lat))];
    return geoOrthographic()
      .scale(Math.min(w, h) / 2 - 6)
      .translate([w / 2, h / 2])
      .rotate([this.rotation[0], this.rotation[1], 0])
      .clipAngle(90);
  }

  draw(): void {
    if (!this.width) return;
    const { ctx } = this;
    const proj = this.projection();
    const path = geoPath(proj, ctx);
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.width, this.height);

    const c = {
      ocean: css('--ocean'),
      land: css('--land'),
      grid: css('--grid'),
      past: css('--track-past'),
      future: css('--track-future'),
      swath: css('--swath'),
      swathEdge: css('--swath-edge'),
      sat: css('--accent'),
      fg: css('--fg'),
      bg: css('--bg'),
    };

    const stroke = (obj: GeoPermissibleObjects, color: string, width: number, dash: number[] = []) => {
      ctx.beginPath();
      path(obj);
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.setLineDash(dash);
      ctx.stroke();
      ctx.setLineDash([]);
    };

    ctx.beginPath();
    path(SPHERE);
    ctx.fillStyle = c.ocean;
    ctx.fill();
    stroke(GRATICULE, c.grid, 0.5);
    ctx.beginPath();
    path(LAND);
    ctx.fillStyle = c.land;
    ctx.fill();

    const d = this.data;
    if (d) {
      if (d.corridor && d.corridor.length > 1) {
        const quads: LonLat[][][] = [];
        for (let k = 0; k + 1 < d.corridor.length; k++) {
          const a = d.corridor[k];
          const b = d.corridor[k + 1];
          const ring: LonLat[] = [
            [a.left.lon, a.left.lat],
            [b.left.lon, b.left.lat],
            [b.right.lon, b.right.lat],
            [a.right.lon, a.right.lat],
            [a.left.lon, a.left.lat],
          ];
          quads.push([smallRing(ring)]);
        }
        ctx.beginPath();
        path({ type: 'MultiPolygon', coordinates: quads });
        ctx.fillStyle = c.swath;
        ctx.fill('nonzero');
        stroke({ type: 'LineString', coordinates: d.corridor.map((s) => [s.left.lon, s.left.lat]) }, c.swathEdge, 1);
        stroke({ type: 'LineString', coordinates: d.corridor.map((s) => [s.right.lon, s.right.lat]) }, c.swathEdge, 1);
      }
      if (d.past.length > 1) stroke({ type: 'LineString', coordinates: d.past.map((p) => [p.lon, p.lat]) }, c.past, 1.5, [4, 3]);
      if (d.future.length > 1) stroke({ type: 'LineString', coordinates: d.future.map((p) => [p.lon, p.lat]) }, c.future, 2);
      if (d.position) {
        const xy = proj([d.position.lon, d.position.lat]);
        const visible = this.mode === 'map' || isVisible(this.rotation, d.position);
        if (xy && visible) {
          const [x, y] = xy;
          ctx.beginPath();
          ctx.arc(x, y, 9, 0, 2 * Math.PI);
          ctx.fillStyle = c.bg;
          ctx.globalAlpha = 0.6;
          ctx.fill();
          ctx.globalAlpha = 1;
          ctx.beginPath();
          ctx.arc(x, y, 5.5, 0, 2 * Math.PI);
          ctx.fillStyle = c.sat;
          ctx.fill();
          ctx.lineWidth = 1.5;
          ctx.strokeStyle = c.bg;
          ctx.stroke();
          ctx.font = '600 12px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
          const tw = ctx.measureText(d.label).width;
          const lx = x + 12 + tw > this.width ? x - 12 - tw : x + 12;
          ctx.lineWidth = 3;
          ctx.strokeStyle = c.bg;
          ctx.strokeText(d.label, lx, y + 4);
          ctx.fillStyle = c.fg;
          ctx.fillText(d.label, lx, y + 4);
        }
      }
    }
    stroke(SPHERE, c.grid, 1);
  }
}

function isVisible(rotation: [number, number], p: { lat: number; lon: number }): boolean {
  // The globe's centre is at (-λ0, -φ0); a point is on the near side within 90° of it.
  const r = Math.PI / 180;
  const lat0 = -rotation[1] * r;
  const lon0 = -rotation[0] * r;
  const cos = Math.sin(lat0) * Math.sin(p.lat * r) + Math.cos(lat0) * Math.cos(p.lat * r) * Math.cos(p.lon * r - lon0);
  return cos > 0;
}
