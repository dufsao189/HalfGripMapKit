// The AI preview: the path the bots will be given (the road less ai.margin each side, or the hand-drawn path), its waypoints, and an
// estimate of the line and speeds they will drive. The game bakes its own racing line from the same waypoints (a taut string through
// the room either side, then a speed plan from curvature and grip); this is a simpler copy of that idea, for seeing where the AI will
// brake, not a promise of what it will do.
import { surfaceOf } from './model.js';
import { Curve, V } from './curve.js';

export const GRAVITY = 19.62;     // the game's gravity
const LAT_ACCEL = 1.25 * GRAVITY; // cornering grip of an average AI car (estimate)
const ACCEL = 14, BRAKE = 26, TOP = 78;

export function aiCurve(map, road) {
  if (map.ai.custom && map.ai.custom.length >= 3) return { curve: new Curve(map.ai.custom, true), custom: true };
  return { curve: road, custom: false };
}

// The grip the bots plan with at s: the road section's surface (as MapKit's GripAt), less any slow zone.
export function zoneAt(map, road, s) {
  let grip = 1, jump = false;
  if (road.count > 1) {
    const [i] = road.locate(s);
    const node = map.track.nodes[road.Seg[i]];
    if (node) grip = Math.min(1, surfaceOf(map, node.surface || 'asphalt').grip);
  }
  for (const z of map.ai.zones) {
    if (within(road, s, z.from, z.to)) { grip = Math.min(grip, z.grip); jump = jump || z.jump; }
  }
  return { grip, jump };
}

export function within(road, s, from, to) {
  if (road.closed) {
    const L = road.length, span = ((to - from) % L + L) % L;
    return ((s - from) % L + L) % L <= span;
  }
  return s >= Math.min(from, to) && s <= Math.max(from, to);
}

// Waypoints as MapScene.Stops: every spacing m, and every 1.5 m of climb, from the start round.
export function stops(curve, start, step) {
  const L = curve.end, out = [0];
  let lastY = curve.pointAt(start)[1], since = 0;
  for (let rel = 1; rel < L; rel += 1) {
    since += 1;
    const y = curve.pointAt(start + rel)[1];
    if (since >= step || Math.abs(y - lastY) > 1.5) { out.push(rel); since = 0; lastY = y; }
  }
  while (out.length > 4 && L - out[out.length - 1] < step * 0.4) out.pop();
  return out;
}

export function analyse(map, road) {
  if (road.count < 4) return null;
  const { curve, custom } = aiCurve(map, road);
  const start = custom ? curve.project(road.pointAt(map.track.start), map.ai.heightWeight) : map.track.start;
  const st = stops(curve, start, map.ai.spacing);
  const keep = custom ? 0 : map.ai.margin;
  const waypoints = st.map((rel) => {
    const s = start + rel, p = curve.pointAt(s);
    const rs = custom ? road.project(p, map.ai.heightWeight) : road.norm(s);
    const z = zoneAt(map, road, rs);
    return { p, right: curve.rightAt(s), room: Math.max(1.5, curve.widthAt(s) - keep), grip: z.grip, jump: z.jump };
  });

  // A dense line through the waypoints' corridor, pulled taut.
  const N = Math.max(60, Math.round(curve.end / 4));
  const pts = [], rights = [], rooms = [], grips = [], jumps = [];
  for (let i = 0; i < N; i++) {
    const s = start + curve.end * i / N, p = curve.pointAt(s);
    pts.push(p); rights.push(curve.rightAt(s));
    rooms.push(Math.max(0.5, curve.widthAt(s) - keep));
    const rs = custom ? road.project(p, map.ai.heightWeight) : road.norm(s);
    const z = zoneAt(map, road, rs);
    grips.push(z.grip); jumps.push(z.jump);
  }
  const off = new Float64Array(N);
  const at = (i) => V.add(pts[i], V.mul(rights[i], off[i]));
  const closed = curve.closed;
  for (let it = 0; it < 160; it++) {
    for (let i = 0; i < N; i++) {
      if (!closed && (i === 0 || i === N - 1)) continue;
      const a = at((i - 1 + N) % N), b = at((i + 1) % N);
      const mid = V.mul(V.add(a, b), 0.5);
      const o = V.dot(V.sub(mid, pts[i]), rights[i]);
      off[i] = Math.max(-rooms[i], Math.min(rooms[i], o));
    }
  }
  const line = []; for (let i = 0; i < N; i++) line.push(at(i));

  // Speeds: corner limit from curvature, then acceleration and braking passes.
  const v = new Float64Array(N);
  for (let i = 0; i < N; i++) {
    const a = line[(i - 1 + N) % N], b = line[i], c = line[(i + 1) % N];
    const k = curvature(a, b, c);
    v[i] = jumps[i] ? TOP : Math.min(TOP, Math.sqrt(LAT_ACCEL * grips[i] / Math.max(k, 1e-6)));
  }
  const seg = (i) => V.len(line[i], line[(i + 1) % N]);
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < N; i++) { const j = (i + 1) % N; v[j] = Math.min(v[j], Math.sqrt(v[i] * v[i] + 2 * ACCEL * seg(i))); }
    for (let i = N - 1; i >= 0; i--) { const j = (i + 1) % N; v[i] = Math.min(v[i], Math.sqrt(v[j] * v[j] + 2 * BRAKE * grips[i] * seg(i))); }
  }
  let time = 0;
  for (let i = 0; i < N; i++) time += seg(i) / Math.max(5, (v[i] + v[(i + 1) % N]) / 2);
  return { curve, custom, start, waypoints, line, speeds: v, lapTime: time, top: TOP };
}

function curvature(a, b, c) {
  const ab = V.len(a, b), bc = V.len(b, c), ca = V.len(c, a);
  const cr = V.cross(V.sub(b, a), V.sub(c, a));
  const area2 = Math.hypot(cr[0], cr[1] * 0.3, cr[2]);   // flat-ish: crests are not corners
  return ab * bc * ca > 1e-6 ? 2 * area2 / (ab * bc * ca) : 0;
}

// Copies the road into a hand-drawn AI path: one node every ~30 m, room = the road less the margin.
export function customFromRoad(map, road) {
  const n = Math.max(6, Math.round(road.end / 30)), nodes = [];
  for (let i = 0; i < n; i++) {
    const s = road.end * i / n, p = road.pointAt(s);
    nodes.push({ p: p.map((x) => Math.round(x * 100) / 100), w: Math.max(1.5, Math.round((road.widthAt(s) - map.ai.margin) * 10) / 10), bank: 0 });
  }
  return nodes;
}
