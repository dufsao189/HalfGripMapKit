// The road as a dense polyline: a centripetal Catmull-Rom curve through the nodes, sampled about every 2 m, width and banking eased
// from node to node. The same sums as MapKit/src/Curve.cs, so a distance along the road ("s") means the same place in the editor and
// in the game. Everything here is in the game's coordinates (Unity: x right, y up, z forward, left-handed).

const len = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
const lerp = (a, b, t) => a + (b - a) * t;
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]); return l > 1e-9 ? mul(a, 1 / l) : [0, 0, 1]; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const lerp3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

export const V = { len, add, sub, mul, norm, cross, lerp3, dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2] };

function knot(a, b) { return Math.max(1e-3, Math.sqrt(len(a, b))); }

function catmullRom(p0, p1, p2, p3, u) {
  const t0 = 0, t1 = t0 + knot(p0, p1), t2 = t1 + knot(p1, p2), t3 = t2 + knot(p2, p3);
  const t = lerp(t1, t2, u);
  const mix = (a, b, ta, tb) => add(mul(a, (tb - t) / (tb - ta)), mul(b, (t - ta) / (tb - ta)));
  const a1 = mix(p0, p1, t0, t1), a2 = mix(p1, p2, t1, t2), a3 = mix(p2, p3, t2, t3);
  const b1 = mix(a1, a2, t0, t2), b2 = mix(a2, a3, t1, t3);
  return mix(b1, b2, t1, t2);
}

export class Curve {
  // nodes: [{p:[x,y,z], w, bank}], closed: bool
  constructor(nodes, closed) {
    this.closed = closed;
    this.P = []; this.W = []; this.Bank = []; this.Seg = [];
    const n = nodes.length;
    if (n < 2) { this.Cum = new Float64Array(0); this.length = 0; return; }
    const segs = closed ? n : n - 1;
    for (let i = 0; i < segs; i++) {
      const a = nodes[i], b = nodes[(i + 1) % n];
      const p1 = a.p, p2 = b.p;
      const p0 = closed ? nodes[(i - 1 + n) % n].p : i === 0 ? sub(mul(p1, 2), p2) : nodes[i - 1].p;
      const p3 = closed ? nodes[(i + 2) % n].p : i + 2 >= n ? sub(mul(p2, 2), p1) : nodes[i + 2].p;
      const k = Math.max(2, Math.ceil(len(p1, p2) / 2));
      for (let j = 0; j < k; j++) {
        const t = j / k, e = t * t * (3 - 2 * t);
        this.P.push(catmullRom(p0, p1, p2, p3, t));
        this.W.push(lerp(a.w, b.w, e));
        this.Bank.push(lerp(a.bank || 0, b.bank || 0, e));
        this.Seg.push(i);
      }
    }
    if (!closed) {
      const last = nodes[n - 1];
      this.P.push(last.p.slice()); this.W.push(last.w); this.Bank.push(last.bank || 0); this.Seg.push(n - 1);
    }
    this.Cum = new Float64Array(this.P.length);
    for (let i = 1; i < this.P.length; i++) this.Cum[i] = this.Cum[i - 1] + len(this.P[i - 1], this.P[i]);
    this.length = this.Cum[this.Cum.length - 1] + (closed ? len(this.P[this.P.length - 1], this.P[0]) : 0);
  }

  get count() { return this.P.length; }
  get end() { return this.closed ? this.length : this.Cum[this.Cum.length - 1]; }

  wrap(i) { const n = this.P.length; return this.closed ? ((i % n) + n) % n : Math.min(Math.max(i, 0), n - 1); }

  forward(i) {
    const f = sub(this.P[this.wrap(i + 1)], this.P[this.wrap(i - 1)]);
    return Math.hypot(...f) > 1e-4 ? norm(f) : [0, 0, 1];
  }

  right(i) {
    const f = this.forward(i);
    let flat = [f[2], 0, -f[0]];
    flat = Math.hypot(...flat) > 1e-4 ? norm(flat) : [1, 0, 0];
    const b = this.Bank[i] * Math.PI / 180;
    return norm(sub(mul(flat, Math.cos(b)), [0, Math.sin(b), 0]));
  }

  up(i) {
    const u = cross(this.forward(i), this.right(i));
    return u[1] < 0 ? mul(u, -1) : u;
  }

  norm(s) {
    if (this.closed) { const L = this.length; return ((s % L) + L) % L; }
    return Math.min(Math.max(s, 0), this.end);
  }

  locate(s) {
    s = this.norm(s);
    const c = this.Cum;
    let lo = 0, hi = c.length - 1;
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (c[m] <= s) lo = m; else hi = m - 1; }
    const i = lo;
    const next = i + 1 < c.length ? c[i + 1] : this.length;
    let t = next - c[i] > 1e-5 ? Math.min(1, Math.max(0, (s - c[i]) / (next - c[i]))) : 0;
    if (!this.closed && i === c.length - 1) t = 0;
    return [i, t];
  }

  pointAt(s) { const [i, t] = this.locate(s); return lerp3(this.P[i], this.P[this.wrap(i + 1)], t); }
  rightAt(s) { const [i, t] = this.locate(s); return norm(lerp3(this.right(i), this.right(this.wrap(i + 1)), t)); }
  forwardAt(s) { const [i, t] = this.locate(s); return norm(lerp3(this.forward(i), this.forward(this.wrap(i + 1)), t)); }
  widthAt(s) { const [i, t] = this.locate(s); return lerp(this.W[i], this.W[this.wrap(i + 1)], t); }
  upAt(s) { return norm(cross(this.forwardAt(s), this.rightAt(s))); }

  // Distance along the curve of the sample nearest p (heights weighted like the game's lookups).
  project(p, heightWeight = 1) {
    let best = Infinity, at = 0;
    for (let i = 0; i < this.P.length; i++) {
      const q = this.P[i];
      const dx = q[0] - p[0], dy = (q[1] - p[1]) * heightWeight, dz = q[2] - p[2];
      const d = dx * dx + dy * dy + dz * dz;
      if (d < best) { best = d; at = i; }
    }
    return this.Cum[at];
  }

  nearestIndex(p, heightWeight = 1) {
    let best = Infinity, at = 0;
    for (let i = 0; i < this.P.length; i++) {
      const q = this.P[i];
      const dx = q[0] - p[0], dy = (q[1] - p[1]) * heightWeight, dz = q[2] - p[2];
      const d = dx * dx + dy * dy + dz * dz;
      if (d < best) { best = d; at = i; }
    }
    return at;
  }
}
