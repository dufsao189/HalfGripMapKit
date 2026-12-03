// Checks a map for what goes wrong in the game: each problem says what and where (a distance along the road, or a node / object to
// select), so the editor can jump to it.
import { V } from './curve.js';
import { within } from './ai.js';
import { resolveGrid } from './grid.js';

// groundAt(x, z): the terrain's height there, or null off it (null when the map has no terrain).
export function validate(map, road, meta, groundAt = null) {
  const out = [];
  const err = (msg, at = {}) => out.push({ level: 'error', msg, ...at });
  const warn = (msg, at = {}) => out.push({ level: 'warn', msg, ...at });
  const info = (msg, at = {}) => out.push({ level: 'info', msg, ...at });
  const nodes = map.track.nodes;

  if (!/^[a-z0-9_-]+$/.test(meta.id || '')) err('The map id (Map details) must be lower case letters, digits, - or _.');
  if (nodes.length < 3) { err('The track needs at least 3 nodes.'); return out; }
  if (!map.track.closed) warn('The track is not a closed loop. Races are laps: the game will drive straight from the end back to the start.');
  if (road.end < 300) warn(`The lap is only ${road.end.toFixed(0)} m. The game's own maps are 1-2 km; the AI and time objectives work best above 600 m.`);

  for (let i = 0; i < nodes.length; i++) {
    const j = (i + 1) % nodes.length;
    if (!map.track.closed && j === 0) break;
    const d = V.len(nodes[i].p, nodes[j].p);
    if (d < 4) warn(`Nodes ${i + 1} and ${j + 1} are only ${d.toFixed(1)} m apart: the road kinks there.`, { node: i });
  }

  // Slopes and corners tighter than the road is wide.
  let worstSlope = 0, worstSlopeS = 0, worstSlopeSeg = 0;
  const n = road.count, seen = new Set();
  for (let i = 0; i < n; i++) {
    const j = road.wrap(i + 4), k = road.wrap(i - 4);
    if (!road.closed && (i < 4 || i >= n - 4)) continue;
    const a = road.P[k], b = road.P[i], c = road.P[j];
    const run = Math.hypot(c[0] - a[0], c[2] - a[2]);
    // Not in a jump zone (a car flies over a steep drop there: a landing slope, the air under a kicker), nor on a section the author
    // ticked as a landing (nodes[i].landing: from that node to the next).
    const flying = map.ai.zones.some((z) => z.jump && within(road, road.Cum[i], z.from, z.to));
    const landing = !!nodes[road.Seg[i]]?.landing;
    if (run > 1 && !flying && !landing) { const sl = Math.abs(c[1] - a[1]) / run; if (sl > worstSlope) { worstSlope = sl; worstSlopeS = road.Cum[i]; worstSlopeSeg = road.Seg[i]; } }
    const radius = turnRadius(a, b, c);
    const seg = road.Seg[i];
    if (radius < road.W[i] * 1.05 && !seen.has(seg)) {
      seen.add(seg);
      warn(`A bend near node ${seg + 1} (radius ${radius.toFixed(0)} m) is tighter than the road is wide: the inside edge folds over itself. Widen the bend or narrow the road.`, { s: road.Cum[i], node: seg });
    }
  }
  const landingTip = ` If cars land on it from a jump, select node ${worstSlopeSeg + 1} and tick Landing?.`;
  if (worstSlope > 0.6) err(`A slope of ${(worstSlope * 100).toFixed(0)}% near ${worstSlopeS.toFixed(0)} m: cars cannot climb it.${landingTip}`, { s: worstSlopeS, node: worstSlopeSeg });
  else if (worstSlope > 0.35) warn(`A slope of ${(worstSlope * 100).toFixed(0)}% near ${worstSlopeS.toFixed(0)} m: slow cars will struggle up it.${landingTip}`, { s: worstSlopeS, node: worstSlopeSeg });

  for (let i = 0; i < nodes.length; i++) if (Math.abs(nodes[i].bank) > 35) warn(`Node ${i + 1} is banked ${nodes[i].bank}°: cars slide off past about 30°.`, { node: i });

  // Where the road comes back over (or into) itself.
  const step = 6, cross = [];
  const idx = [];
  for (let i = 0; i < n; i += 3) idx.push(i);
  for (let a = 0; a < idx.length; a++) {
    const i = idx[a], p = road.P[i];
    for (let b = a + 1; b < idx.length; b++) {
      const j = idx[b], q = road.P[j];
      const along = Math.abs(road.Cum[j] - road.Cum[i]);
      const gap = road.closed ? Math.min(along, road.length - along) : along;
      if (gap < Math.max(40, (road.W[i] + road.W[j]) * 2)) continue;
      const flat = Math.hypot(p[0] - q[0], p[2] - q[2]);
      if (flat > road.W[i] + road.W[j] + 3) continue;
      const dy = Math.abs(p[1] - q[1]);
      const s = road.Cum[i];
      if (cross.some((c) => Math.abs(c - s) < 60)) continue;
      cross.push(s);
      if (dy < 1.5) info(`The road crosses itself near ${s.toFixed(0)} m (a crossroads). Fine for a figure of eight; bots may collide there.`, { s });
      else if (dy < 9) err(`The road passes over itself near ${s.toFixed(0)} m with only ${dy.toFixed(1)} m between: cars will hit the bridge. Make it at least 9 m.`, { s });
      else info(`Bridge over the road near ${s.toFixed(0)} m (${dy.toFixed(0)} m clearance).`, { s });
    }
  }

  // Start, AI and zones.
  for (const z of map.ai.zones) if (z.jump && within(road, map.track.start, z.from - 60, z.to)) warn('The start line is in or just after a jump zone: the grid should be on solid road.', { s: map.track.start });
  const minW = Math.min(...road.W);
  if (!map.ai.custom && map.ai.margin >= minW - 1) warn(`The AI margin (${map.ai.margin} m) leaves the bots almost no room where the road is only ${minW.toFixed(1)} m wide each side.`);
  if (map.ai.custom) {
    for (let i = 0; i < map.ai.custom.length; i++) {
      const p = map.ai.custom[i].p, s = road.project(p, map.ai.heightWeight), q = road.pointAt(s);
      const d = Math.hypot(p[0] - q[0], p[2] - q[2]);
      if (d > road.widthAt(s) + 2 || Math.abs(p[1] - q[1]) > 3) warn(`AI path node ${i + 1} is off the road (${d.toFixed(0)} m from its middle).`, { ai: i });
    }
  }
  for (const z of map.ai.zones) if (z.jump) {
    const hasRamp = map.objects.some((o) => o.type === 'ramp') || nodes.some((nd) => nd.p[1] > map.environment.ground.y + 2);
    if (!hasRamp) info('There is a jump zone but no ramp or raised road: did you mean to add one?');
    break;
  }

  // The starting grid: slots on something, apart, facing the right way, and nothing parked on them.
  const slots = resolveGrid(map, road);
  slots.forEach((sl, i) => {
    const name = sl.player ? `Your grid slot (${i + 1})` : `Grid slot ${i + 1}`;
    const s = road.project(sl.p, map.ai.heightWeight), q = road.pointAt(s);
    const off = Math.hypot(sl.p[0] - q[0], sl.p[2] - q[2]), dy = sl.p[1] - q[1];
    const onRoad = off <= road.widthAt(s) + 2.5 && Math.abs(dy) < 1.5;
    const g = groundAt ? groundAt(sl.p[0], sl.p[2]) : null;
    const onGround = (g != null && Math.abs(sl.p[1] - g) < 1.5) || (map.environment.ground.visible && Math.abs(sl.p[1] - map.environment.ground.y) < 1.5);
    const onProp = map.objects.some((o) => ['box', 'ramp', 'cylinder'].includes(o.type) && o.solid !== false && Math.hypot(o.p[0] - sl.p[0], o.p[2] - sl.p[2]) < Math.max(o.s[0], o.s[2]));
    if (!onRoad && !onGround && !onProp) warn(`${name} isn't on the road or the ground: the car would drop from there. Select it → Onto the surface.`, { s, slot: i });
    else if (onRoad && dy < -0.5) warn(`${name} is below the road surface.`, { s, slot: i });
    const f = road.forwardAt(s), yaw = sl.yaw * Math.PI / 180;
    if (onRoad && Math.sin(yaw) * f[0] + Math.cos(yaw) * f[2] < -0.3) info(`${name} faces back down the road.`, { s, slot: i });
    for (let j = 0; j < i; j++) {
      const o = slots[j];
      if (Math.hypot(o.p[0] - sl.p[0], o.p[2] - sl.p[2]) < 5 && Math.abs(o.p[1] - sl.p[1]) < 3) { warn(`Grid slots ${j + 1} and ${i + 1} overlap: the cars would start inside each other.`, { s, slot: i }); break; }
    }
    if (map.track.closed && within(road, s, map.track.start, map.track.start + 2)) info(`${name} is on the start line.`, { s, slot: i });
  });
  if (slots.length - 1 > 5) info(`${slots.length - 1} bots: the game's own maps race 5. It copes with more, but it was balanced for 5.`);

  // Objects parked on the grid.
  map.objects.forEach((o, i) => {
    if (o.type === 'light' || o.type === 'reset') return;
    const k = slots.findIndex((sl) => Math.hypot(o.p[0] - sl.p[0], o.p[2] - sl.p[2]) < 6 && Math.abs(o.p[1] - sl.p[1]) < 4);
    if (k >= 0) warn(`${o.name || o.type} ${i + 1} is on grid slot ${k + 1}.`, { prop: i });
  });
  if (map.objects.length > 2000) warn(`${map.objects.length} objects: the frame rate may suffer. Named objects each become their own game object.`);
  // Terrain over the road (it would be a wall across it) or under a bridge.
  if (groundAt) {
    let buried = null, offTerrain = 0;
    const end = road.end;
    for (let s = 0; s < end; s += 6) {
      const p = road.pointAt(s), r = road.rightAt(s), w = road.widthAt(s);
      for (const o of [-w * 0.8, 0, w * 0.8]) {
        const x = p[0] + r[0] * o, z = p[2] + r[2] * o, y = p[1] + r[1] * o;
        const g = groundAt(x, z);
        if (g == null) { offTerrain++; continue; }
        if (g > y + 0.4 && buried == null) buried = s;
      }
    }
    if (buried != null) err(`The terrain comes up through the road near ${buried.toFixed(0)} m. Terrain panel → Fit to road, or lower it there.`, { s: buried });
    if (offTerrain > 0) info('Part of the road is off the edge of the terrain (Terrain panel → Centre on the track, or make it bigger).');
  }
  for (const n of nodes) if (n.surface === 'ice') { info('Some road is ice: the bots brake for it too, but expect them to slide.'); break; }

  if (map.environment.music && !/\.(ogg|wav)$/i.test(map.environment.music)) err('Music must be an .ogg (or .wav) file.');

  // Things only a script uses, with no script.
  if (meta && !meta.hasCode) {
    if (map.custom && Object.keys(map.custom).length) info('The map has custom data but no script, so nothing reads it. Map panel → Add a script.');
    if (map.objects.some((o) => /^spinner/i.test(o.name || ''))) info('Objects named "Spinner…" only spin with a script. Map panel → Add a script.');
  }
  if (!out.some((o) => o.level !== 'info')) info('No problems found.');
  return out;
}

function turnRadius(a, b, c) {
  const ab = Math.hypot(b[0] - a[0], b[2] - a[2]), bc = Math.hypot(c[0] - b[0], c[2] - b[2]), ca = Math.hypot(a[0] - c[0], a[2] - c[2]);
  const area2 = Math.abs((b[0] - a[0]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[0] - a[0]));
  return area2 > 1e-6 ? (ab * bc * ca) / (2 * area2) : Infinity;
}
