// Builds what the game will build, for the 3D view: the same road slab, kerbs, barriers, walls, lines, pillars and prop shapes as
// MapKit/src/TrackMesh.cs and Props.cs. Shapes are made in the game's coordinates and mirrored into three.js's (z flipped): the game is
// left-handed, three.js right-handed, so a map looks the same in both.
import * as THREE from 'three';
import { Curve, V } from './curve.js';
import { surfaceOf } from './model.js';

export const LIFT = 0.05, KERB_WIDTH = 2.4, BARRIER_H = 1.6, BARRIER_T = 0.8, WALL_H = 4.5, WALL_T = 1.2, SUPPORT_EVERY = 24;

// Game coordinates <-> three.js
export const toThree = (p) => new THREE.Vector3(p[0], p[1], -p[2]);
export const fromThree = (v) => [v.x, v.y, -v.z];
// Game Euler degrees (applied z, x, y) -> three.js Euler (order YXZ) in the mirrored space, and back.
const D = Math.PI / 180;
export const eulerToThree = (r) => new THREE.Euler(-r[0] * D, -r[1] * D, r[2] * D, 'YXZ');
export const eulerFromThree = (e) => [-e.x / D, -e.y / D, e.z / D];

// Triangles in game coordinates, wound toward a hint direction like Batch in MeshKit.cs.
export class Tris {
  constructor() { this.v = []; }
  quad(a, b, c, d, hint) {
    if (V.dot(V.cross(V.sub(b, a), V.sub(c, a)), hint) < 0) [b, d] = [d, b];
    this.v.push(a, b, c, a, c, d);
  }
  tri(a, b, c, hint) {
    if (V.dot(V.cross(V.sub(b, a), V.sub(c, a)), hint) < 0) [b, c] = [c, b];
    this.v.push(a, b, c);
  }
  span(x0, y0, z0, x1, y1, z1) {
    box(this, (p) => p, [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2], [Math.abs(x1 - x0), Math.abs(y1 - y0), Math.abs(z1 - z0)]);
  }
  geometry() {
    const pos = new Float32Array(this.v.length * 3);
    for (let i = 0; i < this.v.length; i++) {
      const p = this.v[i];
      pos[i * 3] = p[0]; pos[i * 3 + 1] = p[1]; pos[i * 3 + 2] = -p[2];
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.computeVertexNormals();
    return g;
  }
}

const mats = new Map();
export function mat(color, opts = {}) {
  const key = color + JSON.stringify(opts);
  if (!mats.has(key)) {
    const m = opts.unlit
      ? new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, transparent: !!opts.opacity, opacity: opts.opacity ?? 1, depthWrite: !opts.opacity })
      : new THREE.MeshLambertMaterial({ color, side: THREE.DoubleSide, transparent: !!opts.opacity, opacity: opts.opacity ?? 1, flatShading: true });
    mats.set(key, m);
  }
  return mats.get(key);
}

function mesh(tris, color, opts, name) {
  const m = new THREE.Mesh(tris.geometry(), mat(color, opts));
  m.name = name;
  return m;
}

// ---- the road ---------------------------------------------------------------------------------------------------

// groundAt(x, z): the ground's height there (terrain or flat ground), for pillars.
export function buildTrack(map, road, groundAt = () => map.environment.ground.y) {
  const t = map.track, c = t.colors;
  const group = new THREE.Group();
  group.name = 'track';
  const slabs = new Map(), kerbA = new Tris(), kerbB = new Tris(), barrier = new Tris(), wall = new Tris(), line = new Tris();
  const n = road.count;
  if (n < 2) return { group, drivable: [], walls: [] };
  const segs = road.closed ? n : n - 1;
  const ups = [], rights = [];
  for (let i = 0; i < n; i++) { ups.push(road.up(i)); rights.push(road.right(i)); }
  for (let i = 0; i < segs; i++) {
    const j = (i + 1) % n;
    const ua = ups[i], ub = ups[j], ra = rights[i], rb = rights[j];
    const pa = V.add(road.P[i], V.mul(ua, LIFT)), pb = V.add(road.P[j], V.mul(ub, LIFT));
    const wa = road.W[i], wb = road.W[j];
    const la = V.sub(pa, V.mul(ra, wa)), lb = V.sub(pb, V.mul(rb, wb)), rra = V.add(pa, V.mul(ra, wa)), rrb = V.add(pb, V.mul(rb, wb));
    const da = V.mul(ua, -t.thickness), db = V.mul(ub, -t.thickness);
    const uab = V.mul(V.add(ua, ub), 0.5);
    const node = t.nodes[road.Seg[i]];
    const surface = node.surface || 'asphalt';
    if (!slabs.has(surface)) slabs.set(surface, new Tris());
    const slab = slabs.get(surface);
    slab.quad(la, lb, rrb, rra, uab);
    slab.quad(V.add(la, da), V.add(lb, db), V.add(rrb, db), V.add(rra, da), V.mul(uab, -1));
    slab.quad(la, lb, V.add(lb, db), V.add(la, da), V.mul(V.add(ra, rb), -1));
    slab.quad(rra, rrb, V.add(rrb, db), V.add(rra, da), V.add(ra, rb));

    const mid = (road.Cum[i] + (j > i ? road.Cum[j] : road.length)) * 0.5;
    const side = (style, sign) => {
      if (!style || style === 'none') return;
      let off = 0;
      if (style.includes('kerb')) {
        const k = ((mid % 8) + 8) % 8 < 4 ? kerbA : kerbB;
        ribbon(k, pa, pb, ra, rb, ua, ub, sign * wa, sign * (wa + KERB_WIDTH), 0.06, sign * wb, sign * (wb + KERB_WIDTH));
        const oa = V.add(V.add(pa, V.mul(ra, sign * (wa + KERB_WIDTH))), V.mul(ua, 0.06));
        const ob = V.add(V.add(pb, V.mul(rb, sign * (wb + KERB_WIDTH))), V.mul(ub, 0.06));
        k.quad(oa, ob, V.add(ob, db), V.add(oa, da), V.mul(V.add(ra, rb), sign));
        off = KERB_WIDTH;
      }
      if (style.includes('wall')) rail(wall, pa, pb, V.mul(ra, sign), V.mul(rb, sign), wa + off, wb + off, WALL_T, WALL_H);
      else if (style.includes('barrier')) rail(barrier, pa, pb, V.mul(ra, sign), V.mul(rb, sign), wa + off, wb + off, BARRIER_T, BARRIER_H);
    };
    side(node.l, -1);
    side(node.r, 1);
    if (t.centerLine && surface === 'asphalt' && ((mid % 12) + 12) % 12 < 6) ribbon(line, pa, pb, ra, rb, ua, ub, -0.2, 0.2, 0.03);
  }

  const drivable = [];
  for (const [name, tris] of slabs) {
    const m = mesh(tris, name === 'asphalt' ? c.road : surfaceOf(map, name).color, {}, 'road');
    m.userData.surface = name;
    drivable.push(m);
  }
  for (const k of [mesh(kerbA, c.kerbA, {}, 'kerb'), mesh(kerbB, c.kerbB, {}, 'kerb')]) { k.userData.surface = 'asphalt'; drivable.push(k); }
  const walls = [mesh(barrier, c.barrier, {}, 'barrier'), mesh(wall, c.wall, {}, 'wall')];
  for (const m of [...drivable, ...walls, mesh(line, c.line, {}, 'line')]) group.add(m);
  group.add(startLine(road, t.start));
  if (t.supports) { const s = supports(map, road, groundAt); group.add(s); walls.push(s); }
  return { group, drivable, walls };
}

function ribbon(b, pa, pb, ra, rb, ua, ub, a0, a1, lift, b0 = a0, b1 = a1) {
  b.quad(V.add(V.add(pa, V.mul(ra, a0)), V.mul(ua, lift)), V.add(V.add(pb, V.mul(rb, b0)), V.mul(ub, lift)),
    V.add(V.add(pb, V.mul(rb, b1)), V.mul(ub, lift)), V.add(V.add(pa, V.mul(ra, a1)), V.mul(ua, lift)), V.mul(V.add(ua, ub), 0.5));
}

const flat = (v) => { const f = [v[0], 0, v[2]]; return Math.hypot(...f) > 1e-3 ? V.norm(f) : [1, 0, 0]; };

function rail(b, pa, pb, sa, sb, wa, wb, thick, height) {
  const ia = V.add(V.add(pa, V.mul(sa, wa)), [0, -0.3, 0]), ib = V.add(V.add(pb, V.mul(sb, wb)), [0, -0.3, 0]);
  const oa = V.add(ia, V.mul(flat(sa), thick)), ob = V.add(ib, V.mul(flat(sb), thick));
  const h = [0, height + 0.3, 0];
  b.quad(ia, ib, V.add(ib, h), V.add(ia, h), V.mul(V.add(sa, sb), -1));
  b.quad(oa, ob, V.add(ob, h), V.add(oa, h), V.add(sa, sb));
  b.quad(V.add(ia, h), V.add(ib, h), V.add(ob, h), V.add(oa, h), [0, 1, 0]);
}

function startLine(road, start) {
  const white = new Tris(), black = new Tris(), sq = 1.5;
  for (let row = 0; row < 2; row++) {
    const s0 = start - sq + row * sq, s1 = s0 + sq;
    const pa = road.pointAt(s0), pb = road.pointAt(s1), ra = road.rightAt(s0), rb = road.rightAt(s1);
    const ua = road.upAt(s0), ub = road.upAt(s1);
    const w = road.widthAt(start);
    const cols = Math.max(2, Math.round(2 * w / sq));
    for (let c = 0; c < cols; c++) {
      const a0 = -w + 2 * w * c / cols, a1 = -w + 2 * w * (c + 1) / cols;
      ribbon((row + c) % 2 === 0 ? white : black, V.add(pa, V.mul(ua, LIFT)), V.add(pb, V.mul(ub, LIFT)), ra, rb, ua, ub, a0, a1, 0.04);
    }
  }
  const g = new THREE.Group();
  g.add(mesh(white, '#ffffff', {}, 'start'), mesh(black, '#0d0d0d', {}, 'start'));
  return g;
}

function supports(map, road, groundAt) {
  const b = new Tris();
  for (let s = SUPPORT_EVERY * 0.5; s < road.end; s += SUPPORT_EVERY) {
    const p = road.pointAt(s), r = road.rightAt(s), w = road.widthAt(s);
    for (const o of w > 9 ? [-w * 0.55, w * 0.55] : [0]) {
      const at = V.add(p, V.mul(r, o));
      const ground = groundAt(at[0], at[2]);
      const top = at[1] - map.track.thickness + 0.2;
      if (top - ground < 2) continue;
      b.span(at[0] - 1, ground - 0.5, at[2] - 1, at[0] + 1, top, at[2] + 1);
    }
  }
  return mesh(b, map.track.colors.support, {}, 'supports');
}

export function buildGround(map, road) {
  const g = map.environment.ground;
  let cx = 0, cz = 0;
  if (road && road.count) {
    let lo = [Infinity, Infinity], hi = [-Infinity, -Infinity];
    for (const p of road.P) { lo = [Math.min(lo[0], p[0]), Math.min(lo[1], p[2])]; hi = [Math.max(hi[0], p[0]), Math.max(hi[1], p[2])]; }
    cx = (lo[0] + hi[0]) / 2; cz = (lo[1] + hi[1]) / 2;
  }
  const geo = new THREE.PlaneGeometry(g.size, g.size);
  geo.rotateX(-Math.PI / 2);
  const m = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: g.color }));
  m.position.set(cx, g.y, -cz);
  m.name = 'ground';
  m.visible = g.visible;
  m.userData.surface = g.surface || 'grass';
  if (map.environment.terrain.on) m.position.y -= 0.3;
  return m;
}

// ---- props ------------------------------------------------------------------------------------------------------

// Local-space shapes (the prop's base centre at the origin), the same as Props.cs.
function box(b, M, c, s) {
  const h = V.mul(s, 0.5);
  const C = M(c), X = V.sub(M([c[0] + h[0], c[1], c[2]]), C), Y = V.sub(M([c[0], c[1] + h[1], c[2]]), C), Z = V.sub(M([c[0], c[1], c[2] + h[2]]), C);
  for (const [n, u, v] of [[X, Y, Z], [V.mul(X, -1), Y, Z], [Y, X, Z], [V.mul(Y, -1), X, Z], [Z, X, Y], [V.mul(Z, -1), X, Y]]) {
    const f = V.add(C, n);
    b.quad(V.sub(V.sub(f, u), v), V.sub(V.add(f, u), v), V.add(V.add(f, u), v), V.add(V.sub(f, u), v), n);
  }
}

function frustum(b, rx0, rz0, rx1, rz1, y0, y1, sides) {
  const c0 = [0, y0, 0], c1 = [0, y1, 0];
  for (let i = 0; i < sides; i++) {
    const a = i * Math.PI * 2 / sides, a2 = (i + 1) * Math.PI * 2 / sides;
    const d = [Math.cos(a), 0, Math.sin(a)], d2 = [Math.cos(a2), 0, Math.sin(a2)];
    const lo = [d[0] * rx0, y0, d[2] * rz0], lo2 = [d2[0] * rx0, y0, d2[2] * rz0];
    const hi = [d[0] * rx1, y1, d[2] * rz1], hi2 = [d2[0] * rx1, y1, d2[2] * rz1];
    const out = V.add(d, d2);
    if (rx1 > 1e-4 || rz1 > 1e-4) { b.quad(lo, lo2, hi2, hi, out); b.tri(c1, hi, hi2, [0, 1, 0]); }
    else b.tri(lo, lo2, c1, out);
    b.tri(c0, lo, lo2, [0, -1, 0]);
  }
}

function rng(seed) {
  // .NET's System.Random is not reproduced here: rocks look alike, not identical, in the editor and the game.
  let s = (seed >>> 0) || 1;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

function rock(b, s, seed) {
  const R = rng(seed), rings = 4, segs = 8, v = [];
  for (let r = 0; r <= rings; r++) {
    const phi = Math.PI * r / rings, row = [];
    for (let k = 0; k < segs; k++) {
      const th = Math.PI * 2 * k / segs, j = r === 0 || r === rings ? 1 : 0.75 + R() * 0.5;
      const d = [Math.sin(phi) * Math.cos(th) * j, Math.cos(phi) * j, Math.sin(phi) * Math.sin(th) * j];
      row.push([d[0] * s[0] * 0.5, (d[1] * 0.5 + 0.5) * s[1], d[2] * s[2] * 0.5]);
    }
    v.push(row);
  }
  const ctr = [0, s[1] * 0.5, 0];
  for (let r = 0; r < rings; r++) for (let k = 0; k < segs; k++) {
    const k2 = (k + 1) % segs, a = v[r][k], bb = v[r][k2], c = v[r + 1][k2], d = v[r + 1][k];
    const hint = V.sub(V.mul(V.add(V.add(a, bb), V.add(c, d)), 0.25), ctr);
    if (r === 0) b.tri(a, c, d, hint); else if (r === rings - 1) b.tri(a, bb, c, hint); else b.quad(a, bb, c, d, hint);
  }
}

function ramp(b, s) {
  const x = s[0] / 2, z = s[2] / 2;
  const a0 = [-x, 0, -z], a1 = [x, 0, -z], b0 = [-x, 0, z], b1 = [x, 0, z], t0 = [-x, s[1], z], t1 = [x, s[1], z];
  b.quad(a0, a1, t1, t0, [0, s[2], -s[1]]);
  b.quad(a0, a1, b1, b0, [0, -1, 0]);
  b.quad(b0, b1, t1, t0, [0, 0, 1]);
  b.tri(a0, b0, t0, [-1, 0, 0]);
  b.tri(a1, b1, t1, [1, 0, 0]);
}

const ID = (p) => p;

function textTexture(text, w, h, color) {
  const cv = document.createElement('canvas');
  const scale = 256 / Math.max(w, h);
  cv.width = Math.max(16, Math.round(w * scale)); cv.height = Math.max(16, Math.round(h * scale));
  const g = cv.getContext('2d');
  g.fillStyle = color;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  let size = cv.height * 0.8;
  g.font = `bold ${size}px monospace`;
  while (size > 6 && g.measureText(text).width > cv.width * 0.95) { size -= 2; g.font = `bold ${size}px monospace`; }
  g.fillText(text, cv.width / 2, cv.height / 2);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// One prop as a three.js object placed and rotated like the game will place it.
export function buildProp(p, index) {
  const s = p.s.map((v) => Math.max(0.05, Math.abs(v)));
  const o = new THREE.Group();
  o.name = 'prop';
  o.userData = { kind: 'prop', index };
  o.position.copy(toThree(p.p));
  o.rotation.copy(eulerToThree(p.rot));
  const add = (tris, color, opts = {}) => { const m = mesh(tris, color, opts, 'prop'); m.userData = o.userData; o.add(m); return m; };
  let b = new Tris();
  switch (p.type) {
    case 'box': box(b, ID, [0, s[1] / 2, 0], s); add(b, p.color, { unlit: !!p.unlit }); break;
    case 'ramp': ramp(b, s); add(b, p.color, { unlit: !!p.unlit }); break;
    case 'cylinder': frustum(b, s[0] / 2, s[2] / 2, s[0] / 2, s[2] / 2, 0, s[1], 20); add(b, p.color, { unlit: !!p.unlit }); break;
    case 'cone': {
      frustum(b, s[0] / 2, s[2] / 2, s[0] * 0.08, s[2] * 0.08, 0, s[1], 14); add(b, p.color, { unlit: !!p.unlit });
      const base = new Tris(); box(base, ID, [0, s[1] * 0.03, 0], [s[0] * 1.15, s[1] * 0.06, s[2] * 1.15]); add(base, '#1a1a1a');
      break;
    }
    case 'tree': {
      frustum(b, s[0] * 0.09, s[2] * 0.09, s[0] * 0.07, s[2] * 0.07, 0, s[1] * 0.4, 8); add(b, '#54381f');
      const leaves = new Tris(); frustum(leaves, s[0] / 2, s[2] / 2, 0, 0, s[1] * 0.22, s[1], 9); add(leaves, p.color);
      break;
    }
    case 'rock': rock(b, s, p.seed || index * 7919 + 1); add(b, p.color, { unlit: !!p.unlit }); break;
    case 'tyres': {
      const layers = Math.max(1, Math.round(s[1] / 0.7));
      for (let k = 0; k < layers; k++) frustum(b, s[0] / 2, s[2] / 2, s[0] / 2, s[2] / 2, s[1] * k / layers, s[1] * (k + 0.85) / layers, 14);
      add(b, p.color);
      break;
    }
    case 'sign': {
      const d = Math.min(s[2], 0.6);
      box(b, ID, [0, s[1] / 2, 0], [s[0], s[1], d]); add(b, p.color);
      if (p.text) {
        // The text faces the game's +Z of the sign: three.js's -Z after the mirror.
        const plane = new THREE.Mesh(new THREE.PlaneGeometry(s[0] * 0.92, s[1] * 0.85), new THREE.MeshBasicMaterial({ map: textTexture(p.text, s[0], s[1], p.textColor || '#ffffff'), transparent: true }));
        plane.position.set(0, s[1] / 2, -(d / 2 + 0.05));
        plane.rotation.y = Math.PI;
        plane.userData = o.userData;
        o.add(plane);
      }
      break;
    }
    case 'light': {
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.8, 12, 8), new THREE.MeshBasicMaterial({ color: p.color }));
      bulb.userData = o.userData; o.add(bulb);
      // Its reach as a faint ring at its own height: a sphere per light clutters the view.
      const pts = [];
      const rr = Math.max(1, p.range || 25);
      for (let k = 0; k <= 48; k++) pts.push(new THREE.Vector3(Math.cos(k / 48 * Math.PI * 2) * rr, 0, Math.sin(k / 48 * Math.PI * 2) * rr));
      const ring = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: p.color, transparent: true, opacity: 0.35 }));
      ring.raycast = () => {};
      o.add(ring);
      break;
    }
    case 'barrel': frustum(b, 0.9, 0.9, 0.9, 0.9, 0, 2.6, 14); add(b, '#c03020'); break;
    case 'wreck': {
      box(b, ID, [0, 0.9, 0], [3.6, 1.5, 9.2]); add(b, '#5a4030');
      const cab = new Tris(); box(cab, ID, [0, 2.2, -0.6], [3.2, 1.2, 4.4]); add(cab, '#2a2624');
      break;
    }
    case 'reset': {
      box(b, ID, [0, 3, 0], [s[0], 6, s[2]]);
      add(b, '#40a0ff', { unlit: true, opacity: 0.15 });
      break;
    }
    default: box(b, ID, [0, 1, 0], [2, 2, 2]); add(b, '#ff00ff'); break;
  }
  return o;
}

// The props that block or carry a car in the game: test drive collides with them.
export const SOLID_TYPES = new Set(['box', 'ramp', 'cylinder', 'tyres', 'tree', 'rock', 'sign', 'wreck', 'barrel']);

export { Curve };
