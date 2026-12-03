// The sculpted terrain: a heightmap of (res+1)^2 corners over a square, and one painted surface per cell. In map.json the heights are
// base64 little-endian Int16 decimetres and the paint base64 bytes (MapKit/src/MapData.cs reads them); here they are typed arrays,
// decoded once and written back to the map when a brush stroke ends.
import * as THREE from 'three';
import { V } from './curve.js';

export const TERRAIN_SURFACES = ['grass', 'dirt', 'hardpack', 'snow', 'asphalt', 'ice'];

export class Field {
  constructor(t, groundY) {
    this.load(t, groundY);
  }

  load(t, groundY) {
    this.size = t.size; this.res = t.res; this.cx = t.cx; this.cz = t.cz; this.gy = groundY;
    this.names = t.surfaces && t.surfaces.length ? t.surfaces.slice() : TERRAIN_SURFACES.slice();
    const n = this.res + 1;
    this.h = new Float32Array(n * n);
    this.paint = new Uint8Array(this.res * this.res);
    const hb = b64ToBytes(t.heights || '');
    if (hb.length === n * n * 2) {
      const dv = new DataView(hb.buffer);
      for (let i = 0; i < n * n; i++) this.h[i] = dv.getInt16(i * 2, true) * 0.1;
    }
    const pb = b64ToBytes(t.paint || '');
    if (pb.length === this.paint.length) this.paint.set(pb);
    this.key = `${t.size}|${t.res}|${t.cx}|${t.cz}|${(t.heights || '').length}|${hash(t.heights)}|${hash(t.paint)}`;
  }

  // Writes the arrays back into the map's terrain object.
  save(t) {
    const n = this.res + 1, buf = new DataView(new ArrayBuffer(n * n * 2));
    for (let i = 0; i < n * n; i++) buf.setInt16(i * 2, Math.max(-32768, Math.min(32767, Math.round(this.h[i] * 10))), true);
    t.heights = bytesToB64(new Uint8Array(buf.buffer));
    t.paint = bytesToB64(this.paint);
    t.surfaces = this.names.slice();
  }

  get cell() { return this.size / this.res; }
  get x0() { return this.cx - this.size / 2; }
  get z0() { return this.cz - this.size / 2; }

  // Height (game y) at x, z, or null off the terrain.
  heightAt(x, z) {
    const u = (x - this.x0) / this.cell, v = (z - this.z0) / this.cell, r = this.res;
    if (u < 0 || v < 0 || u > r || v > r) return null;
    const i = Math.min(r - 1, Math.floor(u)), j = Math.min(r - 1, Math.floor(v)), fu = u - i, fv = v - j, n = r + 1;
    const a = this.h[j * n + i], b = this.h[j * n + i + 1], c = this.h[(j + 1) * n + i], d = this.h[(j + 1) * n + i + 1];
    return this.gy + (a + (b - a) * fu) + ((c + (d - c) * fu) - (a + (b - a) * fu)) * fv;
  }

  // ---- brushes: centre (x, z) in game coordinates, radius in m, strength 0..1, dt in s ----------------------------

  each(x, z, radius, fn) {
    const n = this.res + 1, c = this.cell;
    const i0 = Math.max(0, Math.floor((x - radius - this.x0) / c)), i1 = Math.min(this.res, Math.ceil((x + radius - this.x0) / c));
    const j0 = Math.max(0, Math.floor((z - radius - this.z0) / c)), j1 = Math.min(this.res, Math.ceil((z + radius - this.z0) / c));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const d = Math.hypot(this.x0 + i * c - x, this.z0 + j * c - z);
      if (d > radius) continue;
      const w = 0.5 + 0.5 * Math.cos(Math.PI * d / radius);   // soft edge
      fn(j * n + i, w, i, j);
    }
  }

  raise(x, z, radius, rate, dt) { this.each(x, z, radius, (k, w) => { this.h[k] += rate * w * dt; }); }

  flatten(x, z, radius, target, strength, dt) {
    const t = target - this.gy, a = Math.min(1, strength * 6 * dt);
    this.each(x, z, radius, (k, w) => { this.h[k] += (t - this.h[k]) * a * w; });
  }

  smooth(x, z, radius, strength, dt) {
    const n = this.res + 1, src = this.h.slice(), a = Math.min(1, strength * 8 * dt);
    this.each(x, z, radius, (k, w, i, j) => {
      let s = 0, m = 0;
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        const ii = i + di, jj = j + dj;
        if (ii < 0 || jj < 0 || ii > this.res || jj > this.res) continue;
        s += src[jj * n + ii]; m++;
      }
      this.h[k] += (s / m - this.h[k]) * a * w;
    });
  }

  paintAt(x, z, radius, surface) {
    let idx = this.names.indexOf(surface);
    if (idx < 0) { this.names.push(surface); idx = this.names.length - 1; }
    const c = this.cell, r = this.res;
    for (let j = 0; j < r; j++) {
      const cz = this.z0 + (j + 0.5) * c;
      if (Math.abs(cz - z) > radius + c) continue;
      for (let i = 0; i < r; i++) {
        const cx = this.x0 + (i + 0.5) * c;
        if (Math.hypot(cx - x, cz - z) <= radius) this.paint[j * r + i] = idx;
      }
    }
  }

  // Rolling hills: a few octaves of smooth value noise, up to `height` m.
  hills(height, scale, seed) {
    const n = this.res + 1, rnd = mulberry(seed);
    const octaves = [[scale, 1], [scale / 2.3, 0.45], [scale / 5.1, 0.18]].map(([s, a]) => ({ s, a, g: grid(rnd) }));
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const x = this.x0 + i * this.cell, z = this.z0 + j * this.cell;
      let v = 0;
      for (const o of octaves) v += o.a * valueNoise(o.g, x / o.s, z / o.s);
      this.h[j * n + i] = Math.max(0, v / 1.63) * height;
    }
  }

  clear() { this.h.fill(0); this.paint.fill(0); }

  // Shapes the ground to the road: just under it across its width and kerbs, easing back to the terrain over `blend` m. Each corner
  // takes the lowest of what the road samples near it ask for, so where roads cross the lower one clears the ground under the bridge
  // (the pillars hold the upper one up), and a raised road keeps its bank everywhere else.
  fitToRoad(road, blend = 24, onlySection = null) {
    const n = this.res + 1, c = this.cell, before = this.h.slice();
    const want = new Float32Array(n * n).fill(Infinity);
    for (let k = 0; k < road.count; k++) {
      if (onlySection && !onlySection(road.Seg[k])) continue;
      const p = road.P[k], w = road.W[k] + 3.5, R = w + blend;
      const f = road.forward(k), side = [f[2], 0, -f[0]];
      const i0 = Math.max(0, Math.floor((p[0] - R - this.x0) / c)), i1 = Math.min(this.res, Math.ceil((p[0] + R - this.x0) / c));
      const j0 = Math.max(0, Math.floor((p[2] - R - this.z0) / c)), j1 = Math.min(this.res, Math.ceil((p[2] + R - this.z0) / c));
      const y = p[1] - this.gy - 0.25;
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const dx = this.x0 + i * c - p[0], dz = this.z0 + j * c - p[2];
        if (Math.abs(dx * f[0] + dz * f[2]) > 2.5 + c) continue;
        const d = Math.abs(dx * side[0] + dz * side[2]);
        if (d > R) continue;
        const kk = j * n + i;
        // Inside the width (plus one cell, so a cell never slopes up into the road's edge) the road's height; then easing out.
        const t = d <= w + c ? 1 : 1 - smoothstep((d - w - c) / blend);
        const v = before[kk] + (y - before[kk]) * t;
        if (v < want[kk]) want[kk] = v;
      }
    }
    for (let k = 0; k < n * n; k++) if (want[k] !== Infinity) this.h[k] = want[k];
  }

  // ---- three.js mesh: indexed, flat shaded, vertex colours from the cells around each corner ------------------------

  buildMesh(colorOf) {
    const n = this.res + 1, c = this.cell;
    const pos = new Float32Array(n * n * 3), col = new Float32Array(n * n * 3);
    const idx = new (n * n > 65535 ? Uint32Array : Uint16Array)(this.res * this.res * 6);
    let q = 0;
    for (let j = 0; j < this.res; j++) for (let i = 0; i < this.res; i++) {
      const a = j * n + i, b = a + 1, cc = a + n + 1, d = a + n;
      idx[q++] = a; idx[q++] = cc; idx[q++] = b;
      idx[q++] = a; idx[q++] = d; idx[q++] = cc;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    this.geometry = g;
    this.colorOf = colorOf;
    this.updateMesh();
    const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide }));
    m.name = 'terrain';
    return m;
  }

  updateMesh() {
    const n = this.res + 1, c = this.cell, r = this.res;
    const pos = this.geometry.attributes.position.array, col = this.geometry.attributes.color.array;
    const cols = this.names.map((s) => new THREE.Color(this.colorOf(s)));
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const k = j * n + i;
      pos[k * 3] = this.x0 + i * c; pos[k * 3 + 1] = this.gy + this.h[k]; pos[k * 3 + 2] = -(this.z0 + j * c);
      // The colour of the cell up and to the right (the runtime's cells are one colour each; this is close).
      const ci = Math.min(r - 1, i), cj = Math.min(r - 1, j);
      const s = cols[this.paint[cj * r + ci]] || cols[0];
      col[k * 3] = s.r; col[k * 3 + 1] = s.g; col[k * 3 + 2] = s.b;
    }
    this.geometry.attributes.position.needsUpdate = true;
    this.geometry.attributes.color.needsUpdate = true;
    this.geometry.computeBoundingSphere();
    this.geometry.computeBoundingBox();
  }
}

// ---- helpers ------------------------------------------------------------------------------------------------------

function b64ToBytes(s) {
  try { const bin = atob(s); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; }
  catch (e) { return new Uint8Array(0); }
}

function bytesToB64(u) {
  let s = '';
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
  return btoa(s);
}

function hash(s) {
  if (!s) return 0;
  let h = 2166136261;
  for (let i = 0; i < s.length; i += Math.max(1, Math.floor(s.length / 4096))) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

const smoothstep = (t) => { t = Math.min(1, Math.max(0, t)); return t * t * (3 - 2 * t); };

function mulberry(a) {
  return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

function grid(rnd) { const g = new Float32Array(256 * 256); for (let i = 0; i < g.length; i++) g[i] = rnd(); return g; }

function valueNoise(g, x, z) {
  const xi = Math.floor(x), zi = Math.floor(z), fx = smoothstep(x - xi), fz = smoothstep(z - zi);
  const at = (i, j) => g[((j & 255) * 256) + (i & 255)];
  const a = at(xi, zi), b = at(xi + 1, zi), c = at(xi, zi + 1), d = at(xi + 1, zi + 1);
  return a + (b - a) * fx + ((c + (d - c) * fx) - (a + (b - a) * fx)) * fz;
}

export { V };
