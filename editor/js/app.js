// Half Grip MapKit editor: wires the map store to the 3D view, the tools, the side panels and the code tab.
import * as THREE from 'three';
import { Store, PROP_TYPES, EDGES, WEATHER, SURFACES, surfaceOf, defaultNode, defaultProp, round2, toJson, normalize, newMeta, slug, MAPKIT_VERSION } from './model.js';
import { Curve, V } from './curve.js';
import { Viewport } from './viewport.js';
import { toThree, fromThree, eulerFromThree } from './preview.js';
import { analyse, customFromRoad } from './ai.js';
import { validate } from './validate.js';
import { exportZip, importFile, download } from './export.js';
import { customTemplate } from './template.js';
import { TestDrive } from './drive.js';
import { CodeTab } from './code.js';
import { Field } from './terrain.js';
import { resolveGrid, GRID_LAYOUTS, MAX_BOTS } from './grid.js';

const $ = (s, el = document) => el.querySelector(s);
const h = (tag, attrs = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'class') e.className = v;
    else if (v === true) e.setAttribute(k, '');
    else if (v !== false && v != null) e.setAttribute(k, v);
  }
  for (const c of kids.flat()) if (c != null) e.append(c.nodeType ? c : document.createTextNode(c));
  return e;
};

const store = new Store();
const vp = new Viewport($('#view'));
const drive = new TestDrive(vp, $('#hud'));
const code = new CodeTab($('#code-host'), store);
let road = new Curve([], true);
let analysis = null;
let issues = [];
let tool = 'select';
let sel = null;          // { kind: 'node'|'prop'|'ai'|'zone', index }
let propType = 'box';
let panel = 'select';
let zoneDraft = null;    // first click of a new zone: its start s
let dragging = false;
let fromInspector = false;
let field = null;        // the terrain being shown and sculpted (terrain.js), or null when the map has none
let fieldSig = '';
let keepField = false;   // the map's terrain was just written from field: no need to read it back
const brush = { mode: 'raise', radius: 30, strength: 0.5, surface: 'dirt', hills: { height: 25, scale: 260, seed: 1 }, blend: 24 };
let stroke = null;       // a brush stroke in progress: { at: [x, y, z] game coords, target, painted }

// ---- rebuilding ----------------------------------------------------------------------------------------------------

let aiTimer = 0;
function rebuild(what = 'all') {
  const m = store.map;
  road = new Curve(m.track.nodes, m.track.closed);
  if (m.track.start > road.end) m.track.start = 0;
  vp.setEnvironment(m);
  syncTerrain(m);
  vp.buildTrack(m, road, groundAt);
  if (what !== 'drag-prop') vp.buildProps(m);
  if (!dragging) vp.buildHandles(m, road, sel);
  vp.buildZones(m, road, sel);
  clearTimeout(aiTimer);
  aiTimer = setTimeout(() => {
    analysis = analyse(m, road);
    vp.buildAi(m, road, analysis);
    issues = validate(m, road, { ...store.meta, hasCode: !!store.code.trim() }, field ? (x, z) => field.heightAt(x, z) : null);
    status();
    if (panel === 'ai' || panel === 'check') renderPanel();
  }, dragging ? 120 : 30);
  if (!dragging) attachGizmo();
  status();
  if (!fromInspector) renderPanel();
  $('#title').textContent = m.name || 'Untitled';
}

store.on((what) => {
  if (what === 'all') { sel = null; zoneDraft = null; code.load(); }
  rebuild(what);
});

function status() {
  const errs = issues.filter((i) => i.level === 'error').length, warns = issues.filter((i) => i.level === 'warn').length;
  $('#status').innerHTML = '';
  $('#status').append(
    h('span', { class: 'credit' }, 'Made by Dufsao189 and Claude AI ❤️'),
    h('span', {}, `Lap ${road.end.toFixed(0)} m`),
    h('span', {}, `${store.map.track.nodes.length} nodes`),
    h('span', {}, `${store.map.objects.length} objects`),
    analysis ? h('span', { title: 'A rough estimate from the AI preview' }, `AI lap ≈ ${analysis.lapTime.toFixed(0)} s`) : null,
    h('a', { href: '#', class: errs ? 'bad' : warns ? 'meh' : 'ok', onclick: (e) => { e.preventDefault(); showPanel('check'); } }, errs || warns ? `${errs} problems, ${warns} warnings` : 'No problems'),
    h('span', { class: 'hint' }, hint()),
  );
}

function hint() {
  if (drive.active) return 'Test run: Esc to stop';
  switch (tool) {
    case 'track': return 'Click the ground: add a node after the selected one · click the road: insert a node · drag the gizmo to move (green arrow = height)';
    case 'ai': return store.map.ai.custom ? 'Click: add an AI node after the selected one · click the road: insert · Del removes' : 'The AI follows the road. To draw its path yourself: AI panel → Draw my own path';
    case 'props': return `Click to place: ${PROP_TYPES[propType].label} · W move · E rotate · R resize · Ctrl+D duplicate`;
    case 'terrain': return brush.mode === 'paint'
      ? `Drag to paint ${SURFACES[brush.surface]?.label || brush.surface}: on the terrain, or on the road (sets that section's surface) · [ ] brush size`
      : `Drag to ${brush.mode} the terrain (Shift: the opposite) · [ ] brush size · right drag: orbit`;
    case 'zones': return zoneDraft == null ? 'Click the road where the zone starts' : 'Click the road where the zone ends (Esc to cancel)';
    default: return 'Click to select · right drag: orbit · middle drag: pan · wheel: zoom · F: focus · T: top view';
  }
}

// ---- terrain -------------------------------------------------------------------------------------------------------

function terrainSig(m) {
  const t = m.environment.terrain;
  return [t.size, t.res, t.cx, t.cz, t.heights.length, t.heights, t.paint, t.surfaces.join(), m.environment.ground.y, JSON.stringify(m.surfaces)].join('|');
}

// Keeps `field` and the terrain mesh in step with the map.
function syncTerrain(m) {
  const t = m.environment.terrain;
  if (!t.on) { field = null; fieldSig = ''; vp.setTerrain(null); return; }
  const sig = terrainSig(m);
  if (keepField && field) { keepField = false; fieldSig = sig; field.updateMesh(); return; }
  if (field && sig === fieldSig) return;
  field = new Field(t, m.environment.ground.y);
  vp.setTerrain(field.buildMesh((name) => surfaceOf(m, name).color));
  fieldSig = sig;
}

function groundAt(x, z) {
  const y = field ? field.heightAt(x, z) : null;
  return y == null ? store.map.environment.ground.y : y;
}

// What the test-run marker stands on.
drive.surfaceOf = (hit) => {
  const m = store.map;
  if (hit.object === vp.terrainMesh && field) {
    const c = field.cell, i = Math.floor((fromThree(hit.point)[0] - field.x0) / c), j = Math.floor((fromThree(hit.point)[2] - field.z0) / c);
    const k = Math.max(0, Math.min(field.res - 1, j)) * field.res + Math.max(0, Math.min(field.res - 1, i));
    const sf = surfaceOf(m, field.names[field.paint[k]] || 'grass');
    return { ...sf, grip: sf.grip * m.environment.grip };
  }
  const name = hit.object.userData.surface || (hit.object.name === 'ground' ? m.environment.ground.surface : 'asphalt');
  const sf = surfaceOf(m, name === 'terrain' ? 'grass' : name);
  return { ...sf, grip: sf.grip * m.environment.grip };
};

// Where the brush is: on the terrain (or, painting, on the road too), else on the flat ground.
function brushHit(e) {
  const m = store.map;
  const objs = vp.terrainMesh ? [vp.terrainMesh] : [];
  if (brush.mode === 'paint') objs.unshift(...(vp.roadMeshes || []));
  const hit = objs.length ? vp.hit(e, objs) : null;
  if (hit) return { point: fromThree(hit.point), road: hit.object !== vp.terrainMesh, three: hit.point };
  const p = vp.onPlane(e, m.environment.ground.y);
  return p ? { point: fromThree(p), road: false, three: p } : null;
}

function terrainOn() {
  if (store.map.environment.terrain.on) return true;
  toast('Turn the terrain on first (Terrain panel).');
  showPanel('terrain');
  return false;
}

function applyBrush(dt) {
  if (!stroke || !field) return;
  const [x, y, z] = stroke.at;
  const sgn = stroke.lower ? -1 : 1;
  switch (brush.mode) {
    case 'raise': field.raise(x, z, brush.radius, sgn * brush.strength * 14, dt); break;
    case 'lower': field.raise(x, z, brush.radius, -brush.strength * 14, dt); break;
    case 'smooth': field.smooth(x, z, brush.radius, brush.strength, dt); break;
    case 'flatten': field.flatten(x, z, brush.radius, stroke.target, brush.strength, dt); break;
    case 'paint':
      if (stroke.road) paintRoad(stroke.at);
      else field.paintAt(x, z, brush.radius, brush.surface);
      break;
  }
  if (brush.mode !== 'paint' || !stroke.road) field.updateMesh();
}

// The paint brush on the road sets the surface of the section under it (from one node to the next).
function paintRoad(at) {
  const i = road.Seg[road.nearestIndex(at)];
  const n = store.map.track.nodes[i];
  if (!n || n.surface === brush.surface) return;
  stroke.painted = true;
  store.change((m) => { m.track.nodes[i].surface = brush.surface; }, { checkpoint: false });
}

function endStroke() {
  if (!stroke) return;
  const s0 = stroke;
  stroke = null;
  if (!field || (brush.mode === 'paint' && s0.road)) return;
  keepField = true;
  store.change((m) => field.save(m.environment.terrain), { checkpoint: false });
}

// Resizes or moves the terrain, keeping the heights and paint that are still on it.
function reshapeTerrain(m, size, res, cx, cz) {
  const t = m.environment.terrain;
  const old = field || new Field(t, m.environment.ground.y);
  const nf = new Field({ size, res, cx, cz, surfaces: old.names }, m.environment.ground.y);
  const n = res + 1, c = size / res;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const y = old.heightAt(cx - size / 2 + i * c, cz - size / 2 + j * c);
    nf.h[j * n + i] = y == null ? 0 : y - old.gy;
  }
  for (let j = 0; j < res; j++) for (let i = 0; i < res; i++) {
    const x = cx - size / 2 + (i + 0.5) * c, z = cz - size / 2 + (j + 0.5) * c;
    const oi = Math.floor((x - old.x0) / old.cell), oj = Math.floor((z - old.z0) / old.cell);
    if (oi >= 0 && oj >= 0 && oi < old.res && oj < old.res) nf.paint[j * res + i] = old.paint[oj * old.res + oi];
  }
  Object.assign(t, { size, res, cx, cz });
  nf.save(t);
}

// A terrain square round the track with room to spare, centred on it.
function terrainAroundTrack(m) {
  let lo = [Infinity, Infinity], hi = [-Infinity, -Infinity];
  for (const p of road.P) { lo = [Math.min(lo[0], p[0]), Math.min(lo[1], p[2])]; hi = [Math.max(hi[0], p[0]), Math.max(hi[1], p[2])]; }
  if (!isFinite(lo[0])) return { size: 1000, cx: 0, cz: 0 };
  const size = Math.min(6000, Math.ceil((Math.max(hi[0] - lo[0], hi[1] - lo[1]) + 500) / 100) * 100);
  return { size, cx: Math.round((lo[0] + hi[0]) / 2), cz: Math.round((lo[1] + hi[1]) / 2) };
}

// Whole-terrain changes, as one undo step each.
// Sets every object off the road down (or up) onto the terrain: after hills are made, trees and rocks stay where they were.
function objectsOntoTerrain() {
  if (!field) return;
  let moved = 0;
  set((m) => {
    for (const o of m.objects) {
      const s = road.project(o.p, m.ai.heightWeight), q = road.pointAt(s);
      if (Math.hypot(o.p[0] - q[0], o.p[2] - q[2]) < road.widthAt(s) + 4) continue;   // on or by the road: leave it
      const y = field.heightAt(o.p[0], o.p[2]);
      if (y == null || Math.abs(y - o.p[1]) < 0.05) continue;
      o.p[1] = round2(y); moved++;
    }
  });
  toast(moved ? `${moved} objects put onto the terrain.` : 'Everything is already on the terrain.');
}

function terrainOp(fn) {
  if (!field) return;
  store.checkpoint();
  fn(field);
  keepField = true;
  store.change((m) => field.save(m.environment.terrain), { checkpoint: false });
}

// ---- the gizmo -----------------------------------------------------------------------------------------------------

let gizmoMode = 'translate';
function attachGizmo() {
  vp.tc.detach();
  if (!sel || drive.active) return;
  let obj = null;
  if (sel.kind === 'node') obj = vp.nodeHandles?.[sel.index];
  else if (sel.kind === 'ai') obj = vp.aiHandles?.[sel.index];
  else if (sel.kind === 'prop') obj = vp.propObjects?.[sel.index];
  else if (sel.kind === 'slot' && store.map.track.grid.custom) obj = vp.slotHandles?.[sel.index];
  if (!obj || !isShown(obj)) return;
  const slotTurn = sel.kind === 'slot' && gizmoMode === 'rotate';
  vp.tc.setMode(sel.kind === 'prop' ? gizmoMode : slotTurn ? 'rotate' : 'translate');
  vp.tc.setSpace(sel.kind === 'prop' && gizmoMode !== 'translate' ? 'local' : 'world');
  // A slot only turns about the vertical.
  vp.tc.showX = vp.tc.showZ = !slotTurn;
  vp.tc.attach(obj);
}

vp.tc.addEventListener('mouseDown', () => { store.checkpoint(); dragging = true; });
vp.tc.addEventListener('mouseUp', () => { dragging = false; if (sel?.kind === 'prop') commitPropScale(); rebuild(); });
vp.tc.addEventListener('objectChange', () => {
  const o = vp.tc.object;
  if (!o || !sel) return;
  if (sel.kind === 'node' || sel.kind === 'ai') {
    const lift = sel.kind === 'node' ? 1.5 : 2.5;
    const p = fromThree(o.position.clone().sub(new THREE.Vector3(0, lift, 0))).map(round2);
    store.change((m) => { (sel.kind === 'node' ? m.track.nodes : m.ai.custom)[sel.index].p = p; }, { checkpoint: false });
  } else if (sel.kind === 'slot') {
    const p = fromThree(o.position).map(round2), yaw = Math.round(-o.rotation.y * 180 / Math.PI * 10) / 10;
    store.change((m) => { const sl = m.track.grid.slots[sel.index]; if (sl) { sl.p = p; sl.yaw = yaw; } }, { checkpoint: false, what: 'drag-slot' });
  } else if (sel.kind === 'prop') {
    const p = fromThree(o.position).map(round2), r = eulerFromThree(o.rotation).map((x) => Math.round(x * 10) / 10);
    store.change((m) => { m.objects[sel.index].p = p; m.objects[sel.index].rot = r; }, { checkpoint: false, what: 'drag-prop' });
  }
});

function commitPropScale() {
  const o = vp.propObjects?.[sel.index];
  if (!o || (o.scale.x === 1 && o.scale.y === 1 && o.scale.z === 1)) return;
  const k = [o.scale.x, o.scale.y, o.scale.z];
  store.change((m) => { const pr = m.objects[sel.index]; pr.s = pr.s.map((v, i) => round2(Math.max(0.1, v * Math.abs(k[i])))); }, { checkpoint: false });
}

// ---- selection and tools ---------------------------------------------------------------------------------------------

function select(s, focus = false) {
  sel = s;
  if (s && s.kind !== 'zone') panel = 'select';
  if (s && s.kind === 'zone') panel = 'ai';
  vp.buildHandles(store.map, road, sel);
  vp.buildZones(store.map, road, sel);
  attachGizmo();
  renderPanel();
  if (focus && s) {
    const p = s.kind === 'node' ? store.map.track.nodes[s.index]?.p : s.kind === 'prop' ? store.map.objects[s.index]?.p : s.kind === 'ai' ? store.map.ai.custom?.[s.index]?.p : s.kind === 'slot' ? resolveGrid(store.map, road)[s.index]?.p : null;
    if (p) vp.focus(p);
  }
}

function setTool(t) {
  tool = t;
  zoneDraft = null;
  for (const b of document.querySelectorAll('#tools [data-tool]')) b.classList.toggle('on', b.dataset.tool === t);
  $('#palette').hidden = t !== 'props';
  $('#brushes').hidden = t !== 'terrain';
  if (t !== 'terrain') vp.brush(null);
  if (t === 'terrain') { if (!store.map.environment.terrain.on) toast('The terrain is off: turn it on in the Terrain panel.'); showPanel('terrain'); }
  status();
}

for (const b of document.querySelectorAll('#tools [data-tool]')) b.addEventListener('click', () => setTool(b.dataset.tool));

// Prop palette.
for (const [type, d] of Object.entries(PROP_TYPES)) {
  $('#palette').append(h('button', { 'data-type': type, class: type === propType ? 'on' : '', onclick: (e) => {
    propType = type;
    for (const b of document.querySelectorAll('#palette button')) b.classList.toggle('on', b.dataset.type === type);
    status();
  } }, d.label));
}

// Terrain brushes.
const BRUSHES = [['raise', 'Raise'], ['lower', 'Lower'], ['smooth', 'Smooth'], ['flatten', 'Flatten'], ['paint', 'Paint']];
function setBrush(mode) {
  brush.mode = mode;
  for (const b of document.querySelectorAll('#brushes button')) b.classList.toggle('on', b.dataset.mode === mode);
  status();
  if (panel === 'terrain') renderPanel();
}
for (const [mode, label] of BRUSHES) $('#brushes').append(h('button', { 'data-mode': mode, class: mode === brush.mode ? 'on' : '', onclick: () => setBrush(mode) }, label));

// ---- the View menu: what the 3D view shows ---------------------------------------------------------------------------

const VIEW_GROUPS = [
  ['Track', [
    ['track', 'Road, kerbs and walls'],
    ['handles', 'Road nodes'],
    ['arrows', 'Track direction'],
    ['gridSlots', 'Start grid'],
  ]],
  ['AI', [
    ['aiLine', 'Racing line', 'The estimated line, coloured by speed: green flat out, red braking.'],
    ['aiWaypoints', 'Waypoints', 'The small cubes: the points the bots steer for. Orange: a slow zone, pink: a jump zone.'],
    ['aiCorridor', 'Room either side', 'The dashed lines: how far off their path the bots may go.'],
    ['zones', 'Zones'],
    ['aiHandles', 'Hand-drawn path nodes'],
  ]],
  ['World', [
    ['terrain', 'Terrain'],
    ['ground', 'Flat ground'],
    ['props', 'Objects (all)'],
  ]],
];

function buildViewMenu() {
  const open = localStorage.getItem('halfgrip-mapkit-view-open') === '1';
  const box = h('div', { id: 'viewmenu', class: open ? 'open' : '' });
  const toggle = h('button', { class: 'vm-toggle', title: 'Show or hide things in the 3D view (V)', onclick: () => {
    box.classList.toggle('open');
    localStorage.setItem('halfgrip-mapkit-view-open', box.classList.contains('open') ? '1' : '0');
  } }, h('span', { class: 'vm-eye' }, '◉'), ' View ', h('span', { class: 'vm-caret' }, '▴'));
  const body = h('div', { class: 'vm-body' });
  const tick = (key, label, title) => {
    const i = h('input', { type: 'checkbox' });
    i.checked = vp.vis[key] !== false;
    i.addEventListener('change', () => { vp.setVisible(key, i.checked); refresh(); });
    return h('label', { title: title || null, 'data-key': key }, i, ' ', label);
  };
  for (const [title, items] of VIEW_GROUPS) {
    body.append(h('div', { class: 'vm-group' }, h('b', {}, title), ...items.map(([k, l, t]) => tick(k, l, t))));
  }
  // One line per kind of object, under "Objects (all)".
  const types = h('div', { class: 'vm-types' }, Object.entries(PROP_TYPES).map(([k, d]) => tick('type:' + k, d.label)));
  body.lastChild.append(types);
  body.append(h('div', { class: 'vm-buttons' },
    btn('Show all', () => setAll(false), '', 'Everything, editor markings included.'), btn('Map only', () => setAll(true), '', 'Only what the game will build: hides nodes, arrows, the grid, AI lines and zones.')));
  function setAll(mapOnly) {
    const map = ['track', 'terrain', 'ground', 'props'];
    for (const [, items] of VIEW_GROUPS) for (const [k] of items) vp.setVisible(k, !mapOnly || map.includes(k));
    for (const k of Object.keys(PROP_TYPES)) vp.setVisible('type:' + k, true);
    for (const i of body.querySelectorAll('label[data-key] input')) i.checked = vp.vis[i.parentElement.dataset.key] !== false;
    refresh();
  }
  function refresh() {
    types.classList.toggle('off', vp.vis.props === false);
    // A hidden selection can't be dragged: drop the gizmo from it.
    if (sel && vp.tc.object && !isShown(vp.tc.object)) vp.tc.detach();
  }
  box.append(body, toggle);
  $('#view').append(box);
  refresh();
  return box;
}
function isShown(o) { for (let x = o; x; x = x.parent) if (!x.visible) return false; return true; }
const viewMenu = buildViewMenu();

// Click (not drag) on the view.
let downAt = null;
const canvas = vp.renderer.domElement;
canvas.addEventListener('pointerdown', (e) => {
  if (e.button === 0) downAt = [e.clientX, e.clientY];
  if (e.button !== 0 || tool !== 'terrain' || drive.active) return;
  if (!terrainOn()) return;
  const hit = brushHit(e);
  if (!hit) return;
  store.checkpoint();
  stroke = { at: hit.point, road: hit.road, lower: e.shiftKey, target: field.heightAt(hit.point[0], hit.point[2]) ?? hit.point[1] };
  canvas.setPointerCapture(e.pointerId);
  applyBrush(1 / 60);
});
canvas.addEventListener('pointermove', (e) => {
  if (tool !== 'terrain' || drive.active) return;
  const hit = brushHit(e);
  vp.brush(hit ? hit.three : null, brush.radius);
  if (stroke && hit) { stroke.at = hit.point; stroke.lower = e.shiftKey; if (brush.mode === 'paint') stroke.road = hit.road; }
});
canvas.addEventListener('pointerleave', () => { if (!stroke) vp.brush(null); });
window.addEventListener('pointerup', (e) => { if (e.button === 0) endStroke(); });
canvas.addEventListener('pointerup', (e) => {
  if (e.button !== 0 || !downAt || drive.active) return;
  const moved = Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]);
  downAt = null;
  if (moved > 5 || vp.tc.dragging || vp.tc.axis || tool === 'terrain') return;
  click(e);
});

function surfaceHit(e, withProps = true) {
  const objs = [...(vp.roadMeshes || []), ...(withProps ? vp.propObjects || [] : []), ...vp.layers.ground.children.filter((g) => g.visible), ...(vp.terrainMesh ? [vp.terrainMesh] : [])];
  const hit = vp.hit(e, objs);
  if (hit) return { point: fromThree(hit.point).map(round2), onRoad: (vp.roadMeshes || []).includes(hit.object), hit };
  const p = vp.onPlane(e, store.map.environment.ground.y);
  return p ? { point: fromThree(p).map(round2), onRoad: false } : null;
}

function click(e) {
  const m = store.map;
  const handle = vp.hit(e, [...(vp.nodeHandles || []), ...(vp.aiHandles || [])]);
  if (tool === 'select') {
    if (handle) return select({ ...handle.object.userData });
    const prop = vp.hit(e, vp.propObjects || []);
    const zone = vp.hit(e, vp.layers.zones.children);
    const roadHit = vp.hit(e, vp.roadMeshes || []);
    if (prop && (!zone || prop.distance <= zone.distance)) return select({ kind: 'prop', index: prop.object.userData.index });
    if (zone) return select({ kind: 'zone', index: zone.object.userData.index });
    const slotHit = vp.hit(e, vp.slotHandles || []);
    if (slotHit) return select({ kind: 'slot', index: slotHit.object.userData.index });
    if (roadHit) { const s = road.project(fromThree(roadHit.point), m.ai.heightWeight); return select({ kind: 'node', index: road.Seg[road.nearestIndex(fromThree(roadHit.point))] }); }
    return select(null);
  }
  if (tool === 'track') {
    if (handle && handle.object.userData.kind === 'node') return select({ ...handle.object.userData });
    const roadHit = vp.hit(e, vp.roadMeshes || []);
    if (roadHit) {
      const i = road.Seg[road.nearestIndex(fromThree(roadHit.point))];
      const at = fromThree(roadHit.point);
      const n = m.track.nodes[i];
      store.change((mm) => mm.track.nodes.splice(i + 1, 0, { ...defaultNode([at[0], n.p[1], at[2]]), w: n.w, l: n.l, r: n.r }));
      return select({ kind: 'node', index: i + 1 });
    }
    const after = sel?.kind === 'node' ? sel.index : m.track.nodes.length - 1;
    const ref = m.track.nodes[after];
    const p = vp.onPlane(e, ref ? ref.p[1] : m.environment.ground.y);
    if (!p) return;
    const at = fromThree(p);
    store.change((mm) => mm.track.nodes.splice(after + 1, 0, ref ? { ...ref, p: at.map(round2) } : defaultNode(at)));
    return select({ kind: 'node', index: after + 1 });
  }
  if (tool === 'ai') {
    if (!m.ai.custom) { toast('The AI follows the road. To draw its path yourself, use the AI panel: “Draw my own path”.'); showPanel('ai'); return; }
    if (handle && handle.object.userData.kind === 'ai') return select({ ...handle.object.userData });
    const ai = new Curve(m.ai.custom, true);
    const roadHit = vp.hit(e, vp.roadMeshes || []);
    const at = roadHit ? fromThree(roadHit.point) : (() => { const p = vp.onPlane(e, m.ai.custom[sel?.kind === 'ai' ? sel.index : 0].p[1]); return p && fromThree(p); })();
    if (!at) return;
    let i;
    if (sel?.kind === 'ai') i = sel.index;
    else i = ai.Seg[ai.nearestIndex(at)];
    const w = m.ai.custom[i].w;
    store.change((mm) => mm.ai.custom.splice(i + 1, 0, { p: at.map(round2), w, bank: 0 }));
    return select({ kind: 'ai', index: i + 1 });
  }
  if (tool === 'props') {
    if (vp.hit(e, vp.propObjects || []) && e.altKey) { const pr = vp.hit(e, vp.propObjects); return select({ kind: 'prop', index: pr.object.userData.index }); }
    const hit = surfaceHit(e);
    if (!hit) return;
    const pr = defaultProp(propType, hit.point);
    // Face down the road, so ramps launch the right way and signs face the drivers.
    if (road.count > 2) {
      const s = road.project(hit.point, m.ai.heightWeight), f = road.forwardAt(s);
      const yaw = Math.atan2(f[0], f[2]) * 180 / Math.PI;
      pr.rot = [0, Math.round(propType === 'sign' ? yaw + 180 : yaw), 0];
      if (propType === 'reset') pr.to = Math.round(s);
    }
    store.change((mm) => mm.objects.push(pr));
    return select({ kind: 'prop', index: m.objects.length - 1 });
  }
  if (tool === 'zones') {
    const roadHit = vp.hit(e, vp.roadMeshes || []);
    if (!roadHit) return;
    const s = Math.round(road.project(fromThree(roadHit.point), m.ai.heightWeight));
    if (zoneDraft == null) { zoneDraft = s; status(); toast(`Zone starts at ${s} m: now click where it ends.`); return; }
    const from = zoneDraft;
    zoneDraft = null;
    store.change((mm) => mm.ai.zones.push({ from, to: s, grip: 0.8, jump: false }));
    return select({ kind: 'zone', index: m.ai.zones.length - 1 });
  }
}

// ---- keyboard ------------------------------------------------------------------------------------------------------

window.addEventListener('keydown', (e) => {
  if (drive.active) return;
  const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName) || document.activeElement?.closest?.('.monaco-editor');
  if (typing) return;
  const ctrl = e.ctrlKey || e.metaKey;
  if (ctrl && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? store.redo() : store.undo(); return; }
  if (ctrl && e.key.toLowerCase() === 'y') { e.preventDefault(); store.redo(); return; }
  if (ctrl && e.key.toLowerCase() === 's') { e.preventDefault(); doExport(); return; }
  if (ctrl && e.key.toLowerCase() === 'd') { e.preventDefault(); duplicate(); return; }
  if (!$('#tab-3d').classList.contains('on')) return;
  switch (e.key) {
    case 'Delete': case 'Backspace': removeSelected(); break;
    case 'Escape': zoneDraft = null; select(null); break;
    case '1': setTool('select'); break;
    case '2': setTool('track'); break;
    case '3': setTool('ai'); break;
    case '4': setTool('props'); break;
    case '5': setTool('zones'); break;
    case '6': setTool('terrain'); break;
    case '[': if (tool === 'terrain') { brush.radius = Math.max(4, Math.round(brush.radius / 1.25)); vp.brush(null); status(); if (panel === 'terrain') renderPanel(); } break;
    case ']': if (tool === 'terrain') { brush.radius = Math.min(300, Math.round(brush.radius * 1.25)); vp.brush(null); status(); if (panel === 'terrain') renderPanel(); } break;
    case 'w': case 'W': gizmoMode = 'translate'; attachGizmo(); break;
    case 'e': case 'E': gizmoMode = 'rotate'; attachGizmo(); break;
    case 'r': case 'R': gizmoMode = 'scale'; attachGizmo(); break;
    case 'f': case 'F': if (sel) select(sel, true); else vp.frame(road); break;
    case 't': case 'T': vp.topView(); break;
    case 'v': case 'V': viewMenu.querySelector('.vm-toggle').click(); break;
    case 'p': case 'P': startDrive(); break;
  }
});

function removeSelected() {
  if (!sel) return;
  const { kind, index } = sel;
  if (kind === 'node' && store.map.track.nodes.length <= 3) { toast('A track needs at least 3 nodes.'); return; }
  if (kind === 'ai' && store.map.ai.custom.length <= 3) { toast('An AI path needs at least 3 nodes. To go back to following the road: AI panel → Follow the road.'); return; }
  if (kind === 'slot') {
    if (!store.map.track.grid.custom) { toast('Laid-out grid: set the number of bots in the Track panel, or press “Move slots freely”.'); return; }
    if (store.map.track.grid.slots.length <= 1) { toast('The player needs a slot.'); return; }
  }
  store.change((m) => {
    if (kind === 'slot') { const wasPlayer = m.track.grid.slots[index].player; m.track.grid.slots.splice(index, 1); if (wasPlayer) m.track.grid.slots[m.track.grid.slots.length - 1].player = true; m.track.grid.bots = m.track.grid.slots.length - 1; }
    if (kind === 'node') m.track.nodes.splice(index, 1);
    if (kind === 'prop') m.objects.splice(index, 1);
    if (kind === 'ai') m.ai.custom.splice(index, 1);
    if (kind === 'zone') m.ai.zones.splice(index, 1);
  });
  select(null);
}

function duplicate() {
  if (sel?.kind === 'slot') return addSlot(sel.index);
  if (sel?.kind !== 'prop') return;
  const src = store.map.objects[sel.index];
  const copy = JSON.parse(JSON.stringify(src));
  const f = [Math.sin(src.rot[1] * Math.PI / 180), 0, Math.cos(src.rot[1] * Math.PI / 180)];
  copy.p = V.add(copy.p, V.mul(f, Math.max(2, src.s[2] * 1.2))).map(round2);
  if (copy.name) copy.name = copy.name.replace(/( \d+)?$/, (m0, n) => ' ' + ((n ? parseInt(n) : 1) + 1));
  store.change((m) => m.objects.push(copy));
  select({ kind: 'prop', index: store.map.objects.length - 1 });
}

// ---- side panel --------------------------------------------------------------------------------------------------

function showPanel(p) { panel = p; renderPanel(); }
for (const b of document.querySelectorAll('#panel-tabs [data-panel]')) b.addEventListener('click', () => showPanel(b.dataset.panel));

// One-line form fields bound to the map.
function set(fn, what) { fromInspector = true; try { store.change(fn, { what }); } finally { fromInspector = false; } }
function num(label, get, put, { step = 1, min, max, unit = '', title } = {}) {
  const i = h('input', { type: 'number', step, min, max, value: +get().toFixed(3) });
  i.addEventListener('change', () => { let v = parseFloat(i.value); if (isNaN(v)) return; if (min != null) v = Math.max(min, v); if (max != null) v = Math.min(max, v); set((m) => put(m, v)); });
  return row(label, h('span', { class: 'with-unit' }, i, unit ? h('small', {}, unit) : null), title);
}
function slider(label, get, put, { min, max, step = 1, unit = '', title } = {}) {
  const out = h('input', { type: 'number', step, min, max, value: +get().toFixed(3) });
  const r = h('input', { type: 'range', min, max, step, value: get() });
  let started = false;
  r.addEventListener('input', () => { out.value = r.value; if (!started) { store.checkpoint(); started = true; } fromInspector = true; store.change((m) => put(m, parseFloat(r.value)), { checkpoint: false }); fromInspector = false; });
  r.addEventListener('change', () => { started = false; });
  out.addEventListener('change', () => { const v = parseFloat(out.value); if (!isNaN(v)) { r.value = v; set((m) => put(m, v)); } });
  return row(label, h('span', { class: 'slider' }, r, out, unit ? h('small', {}, unit) : null), title);
}
function text(label, get, put, { title, area = false } = {}) {
  const i = h(area ? 'textarea' : 'input', { type: 'text', rows: area ? 3 : null });
  i.value = get() ?? '';
  i.addEventListener('change', () => set((m) => put(m, i.value)));
  return row(label, i, title);
}
function check(label, get, put, title) {
  const i = h('input', { type: 'checkbox' });
  i.checked = !!get();
  i.addEventListener('change', () => set((m) => put(m, i.checked)));
  return row(label, i, title);
}
function color(label, get, put, title) {
  const i = h('input', { type: 'color', value: get() });
  i.addEventListener('change', () => set((m) => put(m, i.value)));
  return row(label, i, title);
}
function choice(label, options, get, put, title) {
  const s = h('select', {}, options.map((o) => h('option', { value: Array.isArray(o) ? o[0] : o }, Array.isArray(o) ? o[1] : o)));
  s.value = get();
  s.addEventListener('change', () => set((m) => put(m, s.value)));
  return row(label, s, title);
}
function vec(label, get, put, step = 0.5) {
  const v = get();
  const ins = v.map((x, k) => {
    const i = h('input', { type: 'number', step, value: +x.toFixed(2) });
    i.addEventListener('change', () => { const n = parseFloat(i.value); if (!isNaN(n)) set((m) => { const c = get().slice(); c[k] = n; put(m, c); }); });
    return i;
  });
  return row(label, h('span', { class: 'vec' }, ins));
}
function row(label, control, title) { return h('label', { class: 'row', title: title || null }, h('span', {}, label), control); }
function btn(label, fn, cls = '', title = null) { return h('button', { class: cls, onclick: fn, title }, label); }
function section(title, ...kids) { return h('section', {}, h('h3', {}, title), ...kids); }

function renderPanel() {
  for (const b of document.querySelectorAll('#panel-tabs [data-panel]')) b.classList.toggle('on', b.dataset.panel === panel);
  const host = $('#panel');
  host.innerHTML = '';
  const m = store.map;
  const P = { select: selectPanel, map: mapPanel, track: trackPanel, ai: aiPanel, terrain: terrainPanel, world: worldPanel, check: checkPanel }[panel];
  host.append(...[].concat(P(m)).filter(Boolean));
}

function selectPanel(m) {
  if (!sel) {
    return [h('p', { class: 'muted' }, 'Nothing selected. Click a node, an object or a zone, or pick a tool on the left.'),
      section('Quick start',
        h('ol', { class: 'steps' },
          h('li', {}, 'Track tool (2): click the ground to lay out nodes; drag them, the green arrow lifts them.'),
          h('li', {}, 'Objects tool (4): pick a shape, click to place. Ramps face down the road.'),
          h('li', {}, 'AI panel: check the line (green fast, red braking), add zones where bots need to slow.'),
          h('li', {}, 'Check panel: fix what it finds. P: test run.'),
          h('li', {}, 'Export (Ctrl+S): a .zip to unzip into BepInEx/HalfGripMods, next to MapKit.')))];
  }
  const i = sel.index;
  if (sel.kind === 'node') {
    const n = m.track.nodes[i];
    if (!n) return [];
    const s = road.Cum[road.Seg.indexOf(i)] ?? 0;
    return [section(`Track node ${i + 1} of ${m.track.nodes.length}`,
      vec('Position', () => m.track.nodes[i].p, (mm, v) => { mm.track.nodes[i].p = v; }),
      slider('Height', () => n.p[1], (mm, v) => { mm.track.nodes[i].p[1] = v; }, { min: -20, max: 120, step: 0.5, unit: 'm' }),
      slider('Half width', () => n.w, (mm, v) => { mm.track.nodes[i].w = v; }, { min: 3, max: 40, step: 0.5, unit: 'm', title: 'From the middle of the road to its edge. The game\'s cars are about 9 m long.' }),
      slider('Banking', () => n.bank, (mm, v) => { mm.track.nodes[i].bank = v; }, { min: -45, max: 45, step: 1, unit: '°', title: '+ drops the right edge (for a right-hand bend).' }),
      choice('Left edge', EDGES, () => n.l, (mm, v) => { mm.track.nodes[i].l = v; }, 'From this node to the next.'),
      choice('Right edge', EDGES, () => n.r, (mm, v) => { mm.track.nodes[i].r = v; }),
      choice('Surface', surfaceOptions(), () => n.surface || 'asphalt', (mm, v) => { mm.track.nodes[i].surface = v; }, 'What the road is made of from this node to the next: grip, drag and tyre sound. Or paint it with the Terrain tool (6) → Paint.'),
      check('Landing?', () => n.landing, (mm, v) => { if (v) mm.track.nodes[i].landing = true; else delete mm.track.nodes[i].landing; }, 'From this node to the next is a landing slope: cars come down it from a jump, not drive up it, so the checker does not warn that it is too steep. Changes nothing in the game.'),
      h('p', { class: 'muted' }, `${s.toFixed(0)} m from the first node.`),
      h('div', { class: 'buttons' },
        btn('Start line here', () => set((mm) => { mm.track.start = Math.round(s); })),
        btn('Edges to all nodes', () => set((mm) => mm.track.nodes.forEach((x) => { x.l = n.l; x.r = n.r; }))),
        btn('Width to all', () => set((mm) => mm.track.nodes.forEach((x) => { x.w = n.w; }))),
        btn('Surface to next node', () => { const k = (i + 1) % m.track.nodes.length; set((mm) => { mm.track.nodes[k].surface = n.surface || 'asphalt'; }); select({ kind: 'node', index: k }); }),
        btn('Delete', removeSelected, 'danger')))];
  }
  if (sel.kind === 'ai') {
    const n = m.ai.custom?.[i];
    if (!n) return [];
    return [section(`AI path node ${i + 1}`,
      vec('Position', () => m.ai.custom[i].p, (mm, v) => { mm.ai.custom[i].p = v; }),
      slider('Room', () => n.w, (mm, v) => { mm.ai.custom[i].w = v; }, { min: 1.5, max: 30, step: 0.5, unit: 'm', title: 'How far either side of this line the bots may go.' }),
      h('div', { class: 'buttons' }, btn('Delete', removeSelected, 'danger')))];
  }
  if (sel.kind === 'zone') return aiPanel(m);
  if (sel.kind === 'slot') return slotPanel(m, i);
  const p = m.objects[i];
  if (!p) return [];
  const d = PROP_TYPES[p.type] || {};
  const at = (fn) => (mm, v) => fn(mm.objects[i], v);
  const kids = [
    choice('Type', Object.entries(PROP_TYPES).map(([k, t]) => [k, t.label]), () => p.type, at((o, v) => { o.type = v; })),
    text('Name', () => p.name, at((o, v) => { o.name = v.trim(); }), { title: 'Optional. A named object becomes its own game object of that name, for your script (Custom.cs) to find.' }),
    vec('Position', () => m.objects[i].p, at((o, v) => { o.p = v; })),
    slider('Turn', () => p.rot[1], at((o, v) => { o.rot[1] = v; }), { min: -180, max: 180, step: 1, unit: '°' }),
  ];
  if (!['light', 'barrel', 'wreck'].includes(p.type)) kids.push(vec('Tilt / turn / roll', () => m.objects[i].rot, at((o, v) => { o.rot = v; }), 1));
  if (!['light', 'barrel', 'wreck'].includes(p.type)) kids.push(vec(p.type === 'reset' ? 'Size (y unused)' : 'Size', () => m.objects[i].s, at((o, v) => { o.s = v.map((x) => Math.max(0.1, x)); })));
  if (!['barrel', 'wreck', 'reset'].includes(p.type)) kids.push(color('Colour', () => p.color, at((o, v) => { o.color = v; })));
  if (['box', 'ramp', 'cylinder', 'cone', 'tree', 'rock', 'tyres', 'sign'].includes(p.type)) {
    kids.push(check('Solid', () => p.solid !== false, at((o, v) => { o.solid = v; }), 'Cars hit it (or drive on it). Off: scenery you pass through.'));
    kids.push(check('Counts as a wall', () => p.wall, at((o, v) => { o.wall = v; }), 'The game treats hitting it like hitting a track wall.'));
  }
  if (['box', 'ramp', 'cylinder', 'cone', 'rock'].includes(p.type)) kids.push(check('Glows', () => p.unlit, at((o, v) => { o.unlit = v; }), 'Not lit by anything: neon, signs, markers.'));
  if (p.type === 'sign') { kids.push(text('Text', () => p.text, at((o, v) => { o.text = v; }))); kids.push(color('Text colour', () => p.textColor || '#ffffff', at((o, v) => { o.textColor = v; }))); }
  if (p.type === 'light') { kids.push(slider('Range', () => p.range ?? 25, at((o, v) => { o.range = v; }), { min: 2, max: 150, unit: 'm' })); kids.push(slider('Brightness', () => p.intensity ?? 2, at((o, v) => { o.intensity = v; }), { min: 0, max: 20, step: 0.1 })); }
  if (p.type === 'reset') kids.push(slider('Put cars back at', () => p.to ?? 0, at((o, v) => { o.to = v; }), { min: 0, max: Math.round(road.end), unit: 'm', title: 'A car that resets inside this box goes back to the road this far along it.' }));
  if (p.type === 'rock' || p.type === 'wreck') kids.push(num('Seed', () => p.seed || 0, at((o, v) => { o.seed = Math.round(v); }), { title: 'Changes the shape (rocks) or the model and paint (wrecks).' }));
  if (p.type === 'barrel') kids.push(h('p', { class: 'muted' }, 'The game\'s own explosive barrel. Shown here as a red drum.'));
  if (p.type === 'wreck') kids.push(h('p', { class: 'muted' }, 'A burnt-out car, from the game\'s own AI car models. Shown here as a block.'));
  kids.push(h('div', { class: 'buttons' },
    btn('Drop to surface', () => dropToSurface(i)),
    btn('Duplicate', duplicate),
    btn('Delete', removeSelected, 'danger')));
  return [section(`${d.label || p.type} ${i + 1}`, ...kids)];
}

function dropToSurface(i) {
  const o = vp.propObjects?.[i];
  const p = store.map.objects[i].p;
  const ray = new THREE.Raycaster(toThree(p).add(new THREE.Vector3(0, 200, 0)), new THREE.Vector3(0, -1, 0));
  const hits = ray.intersectObjects([...(vp.roadMeshes || []), ...vp.layers.ground.children, ...(vp.terrainMesh ? [vp.terrainMesh] : []), ...(vp.propObjects || []).filter((x) => x !== o)], true);
  const y = hits.length ? hits[0].point.y : store.map.environment.ground.y;
  set((m) => { m.objects[i].p[1] = round2(y); });
}

function mapPanel(m) {
  const meta = store.meta;
  const setMeta = (k) => (mm, v) => { store.meta[k] = v; };
  return [
    section('Map',
      text('Name', () => m.name, (mm, v) => { mm.name = v; if (!store.meta.idEdited) store.meta.id = slug(v); }, { title: 'Shown on the run map.' }),
      text('Map id', () => meta.id, (mm, v) => { store.meta.id = slug(v); store.meta.idEdited = true; }, { title: 'The mod id: lower case letters and digits. Keep it the same between versions, or saved runs lose the map.' }),
      text('Version', () => meta.version, setMeta('version')),
      text('Author', () => meta.author, (mm, v) => { store.meta.author = v; mm.author = v; }),
      text('Description', () => meta.description, setMeta('description'), { area: true }),
      slider('Time targets', () => m.benchmark, (mm, v) => { mm.benchmark = v; }, { min: 0.5, max: 2, step: 0.05, unit: '×', title: 'Time objectives are the host map\'s, scaled by the lap length, times this. Lower is harder.' })),
    section('Code',
      h('p', { class: 'muted' }, store.code.trim() ? 'This map has its own code (src/Custom.cs). Edit it in the Code tab.' : 'Maps work without code. To make things move, react to laps or patch the game, add a script.'),
      h('div', { class: 'buttons' },
        store.code.trim() ? btn('Open code', () => showTab('code')) : btn('Add a script', () => { store.code = customTemplate(store.meta, m); store.scheduleSave(); code.load(); showTab('code'); rebuild(); }))),
    section('Custom data',
      h('p', { class: 'muted' }, store.code.trim() ? 'Any JSON your script wants (map["custom"] in OnBuild).' : 'Any JSON for your script (map["custom"] in OnBuild). It does nothing on its own: the map needs a script to read it (Add a script, above).'),
      jsonArea(() => m.custom, (mm, v) => { mm.custom = v; })),
  ];
}

function jsonArea(get, put) {
  const t = h('textarea', { rows: 4, spellcheck: 'false', class: 'mono' });
  t.value = JSON.stringify(get(), null, 1);
  t.addEventListener('change', () => { try { const v = JSON.parse(t.value || '{}'); t.classList.remove('bad'); set((m) => put(m, v)); } catch (e) { t.classList.add('bad'); toast('Not valid JSON: ' + e.message); } });
  return t;
}

function trackPanel(m) {
  const t = m.track;
  return [
    section('Track',
      check('Closed loop', () => t.closed, (mm, v) => { mm.track.closed = v; }, 'Races are laps: leave this on.'),
      slider('Start line', () => t.start, (mm, v) => { mm.track.start = v; }, { min: 0, max: Math.max(1, Math.round(road.end)), unit: 'm', title: 'How far along the road from the first (green) node. The grid is behind it.' }),
      slider('Thickness', () => t.thickness, (mm, v) => { mm.track.thickness = v; }, { min: 0.2, max: 6, step: 0.1, unit: 'm' }),
      check('Dashed centre line', () => t.centerLine, (mm, v) => { mm.track.centerLine = v; }),
      check('Pillars under raised road', () => t.supports, (mm, v) => { mm.track.supports = v; })),
    section('Colours', ...[['road', 'Road'], ['line', 'Lines'], ['kerbA', 'Kerb'], ['kerbB', 'Kerb (2)'], ['barrier', 'Barriers'], ['wall', 'Walls'], ['support', 'Pillars']].map(([k, l]) => color(l, () => t.colors[k], (mm, v) => { mm.track.colors[k] = v; }))),
    gridSection(m),
    surfacesSection(m),
    section('Whole track',
      h('div', { class: 'buttons' },
        btn('Reverse direction', () => set((mm) => { mm.track.nodes.reverse(); mm.track.nodes.forEach((n) => { [n.l, n.r] = [n.r, n.l]; n.bank = -n.bank; }); mm.track.start = 0; })),
        btn('Scale ×1.25', () => scaleTrack(1.25)),
        btn('Scale ×0.8', () => scaleTrack(0.8)),
        btn('Flatten', () => set((mm) => mm.track.nodes.forEach((n) => { n.p[1] = mm.environment.ground.y; }))),
        btn('Frame track (F)', () => vp.frame(road)))),
  ];
}

// ---- the starting grid ------------------------------------------------------------------------------------------------

// Turns the laid-out grid into free slots (the same places), so they can be moved one by one.
function freeGrid(mm) {
  const g = mm.track.grid;
  if (g.custom) return;
  g.slots = resolveGrid(mm, road).map((s) => ({ p: s.p.map(round2), yaw: Math.round(s.yaw * 10) / 10, player: s.player }));
  g.custom = true;
}

// A new slot behind the given one (or the back of the grid), as free slots.
function addSlot(after = null) {
  const g = store.map.track.grid;
  if ((g.custom ? g.slots.length : g.bots + 1) > MAX_BOTS) { toast(`${MAX_BOTS} bots at most.`); return; }
  set((mm) => {
    freeGrid(mm);
    const sl = mm.track.grid.slots;
    const src = sl[after ?? sl.length - 1];
    const back = [-Math.sin(src.yaw * Math.PI / 180) * 12, 0, -Math.cos(src.yaw * Math.PI / 180) * 12];
    const s = road.project(V.add(src.p, back), mm.ai.heightWeight), q = road.pointAt(s);
    const p = V.add(src.p, back);
    p[1] = round2(Math.abs(q[1] - src.p[1]) < 6 ? q[1] + 0.05 : src.p[1]);
    sl.splice((after ?? sl.length - 1) + 1, 0, { p: p.map(round2), yaw: src.yaw, player: false });
    mm.track.grid.bots = sl.length - 1;
  });
  select({ kind: 'slot', index: (after ?? store.map.track.grid.slots.length - 2) + 1 });
}

function gridSection(m) {
  const g = m.track.grid;
  const kids = [
    h('p', { class: 'muted' }, g.custom
      ? `Your own slots: ${g.slots.length} (${g.slots.length - 1} bots and you). Click a slot to move it (W) or turn it (E); Ctrl+D adds one behind it, Del removes it.`
      : 'Laid out behind the start line. To place each car yourself, any layout you like: “Move slots freely”.'),
  ];
  if (!g.custom) {
    kids.push(
      choice('Layout', GRID_LAYOUTS, () => g.layout, (mm, v) => { mm.track.grid.layout = v; }),
      g.layout === 'rows' ? slider('Cars per row', () => g.across, (mm, v) => { mm.track.grid.across = Math.round(v); }, { min: 2, max: 4, step: 1 }) : null,
      slider('Bots', () => g.bots, (mm, v) => { mm.track.grid.bots = Math.round(v); }, { min: 0, max: MAX_BOTS, step: 1, title: 'The game\'s own maps race 5. More can be harder to get past; the game copes, but it is not how it was balanced.' }),
      slider('Behind the line', () => g.behind, (mm, v) => { mm.track.grid.behind = v; }, { min: 0, max: 100, step: 1, unit: 'm', title: 'From the start line to the front slot.' }),
      slider('Gap', () => g.gap, (mm, v) => { mm.track.grid.gap = v; }, { min: 6, max: 40, step: 0.5, unit: 'm', title: 'Between one slot (or row) and the next. The cars are about 9 m long.' }),
      choice('You start', [['back', 'At the back'], ['front', 'On pole']], () => g.playerAt, (mm, v) => { mm.track.grid.playerAt = v; }));
  }
  kids.push(slider('Drop height', () => g.lift, (mm, v) => { mm.track.grid.lift = v; }, { min: 0, max: 5, step: 0.1, unit: 'm', title: 'Cars appear this far above their slot and drop onto it, so none start inside the road.' }));
  kids.push(h('div', { class: 'buttons' },
    g.custom
      ? [btn('Add a slot', () => addSlot()), btn('Lay out again', () => { set((mm) => { mm.track.grid.custom = false; mm.track.grid.bots = Math.max(0, mm.track.grid.slots.length - 1); }); select(null); })]
      : btn('Move slots freely', () => { set(freeGrid); renderPanel(); }, 'primary')));
  return section('Start grid', ...kids);
}

function slotPanel(m, i) {
  const g = m.track.grid;
  const slots = resolveGrid(m, road), sl = slots[i];
  if (!sl) return [];
  const title = `Grid slot ${i + 1} of ${slots.length}${sl.player ? ' (you)' : ''}`;
  if (!g.custom) {
    return [section(title,
      h('p', { class: 'muted' }, 'This grid is laid out behind the start line. To move or turn single slots, make them free.'),
      h('div', { class: 'buttons' }, btn('Move slots freely', () => { set(freeGrid); attachGizmo(); renderPanel(); }, 'primary'))), gridSection(m)];
  }
  const at = (fn) => (mm, v) => fn(mm.track.grid.slots[i], v);
  return [section(title,
    vec('Position', () => m.track.grid.slots[i].p, at((o, v) => { o.p = v; })),
    slider('Facing', () => sl.yaw, at((o, v) => { o.yaw = v; }), { min: -180, max: 180, step: 1, unit: '°' }),
    check('You start here', () => sl.player, (mm, v) => {
      const all = mm.track.grid.slots, last = all.length - 1;
      // Unticked: you go to the back slot (or the front, if this was the back).
      const to = v ? i : (i === last ? 0 : last);
      all.forEach((o, k) => { o.player = k === to; });
    }, 'The other slots are the bots\'.'),
    h('div', { class: 'buttons' },
      btn('Onto the surface', () => slotToSurface(i)),
      btn('Face down the road', () => set((mm) => { const o = mm.track.grid.slots[i]; const f = road.forwardAt(road.project(o.p, mm.ai.heightWeight)); o.yaw = Math.round(Math.atan2(f[0], f[2]) * 1800 / Math.PI) / 10; })),
      btn('Add one behind (Ctrl+D)', () => addSlot(i)),
      btn('Delete', removeSelected, 'danger'))),
    gridSection(m)];
}

// Puts a slot on whatever is under it: road, terrain, ground or a solid object.
function slotToSurface(i) {
  const p = store.map.track.grid.slots[i].p;
  const ray = new THREE.Raycaster(toThree(p).add(new THREE.Vector3(0, 6, 0)), new THREE.Vector3(0, -1, 0));
  const hits = ray.intersectObjects([...(vp.roadMeshes || []), ...vp.layers.ground.children, ...(vp.terrainMesh ? [vp.terrainMesh] : []), ...(vp.propObjects || [])], true);
  if (!hits.length) { toast('Nothing under this slot.'); return; }
  set((m) => { m.track.grid.slots[i].p[1] = round2(hits[0].point.y); });
}

function surfaceOptions() { return Object.entries(SURFACES).map(([k, d]) => [k, d.label]); }

// The road's sections by surface, and the surfaces' handling (the map may change it).
function surfacesSection(m) {
  const runs = [];
  m.track.nodes.forEach((n, i) => {
    const sname = n.surface || 'asphalt';
    if (runs.length && runs[runs.length - 1].surface === sname) runs[runs.length - 1].to = i;
    else runs.push({ surface: sname, from: i, to: i });
  });
  if (m.track.closed && runs.length > 1 && runs[0].surface === runs[runs.length - 1].surface) { const last = runs.pop(); runs[0].from = last.from; }
  const list = h('ul', { class: 'runs' }, runs.map((r) => h('li', { class: 'link', onclick: () => select({ kind: 'node', index: r.from }, true) },
    h('i', { class: 'swatch', style: `background:${surfaceOf(m, r.surface).color}` }), `${SURFACES[r.surface]?.label || r.surface}: nodes ${r.from + 1}–${r.to + 2 > m.track.nodes.length ? 1 : r.to + 2}`)));
  const table = h('table', { class: 'surfaces' },
    h('tr', {}, h('th', {}, ''), h('th', { title: 'Cornering and braking grip, 1 = asphalt.' }, 'Grip'), h('th', { title: 'Rolling drag, 1 = asphalt. Dirt is 2.' }, 'Drag'), h('th', { title: 'Off-road tyre sounds.' }, 'Off-road'), h('th', {}, 'Colour')),
    Object.keys(SURFACES).map((k) => {
      const sf = surfaceOf(m, k);
      const put = (field2, v) => set((mm) => { mm.surfaces[k] = { ...(mm.surfaces[k] || {}), [field2]: v }; });
      const numIn = (f2, step) => { const i = h('input', { type: 'number', step, min: 0, max: 10, value: sf[f2] }); i.addEventListener('change', () => { const v = parseFloat(i.value); if (!isNaN(v)) put(f2, v); }); return i; };
      const off = h('input', { type: 'checkbox' }); off.checked = sf.offroad; off.addEventListener('change', () => put('offroad', off.checked));
      const col = h('input', { type: 'color', value: sf.color }); col.addEventListener('change', () => put('color', col.value));
      return h('tr', {}, h('td', {}, SURFACES[k].label), h('td', {}, numIn('grip', 0.05)), h('td', {}, numIn('resistance', 0.1)), h('td', {}, off), h('td', {}, col));
    }));
  return section('Surfaces',
    h('p', { class: 'muted' }, 'Each section of road (node to node) has a surface: set it on a node, or paint the road with the Terrain tool (6) → Paint. The values are the game\'s own for its maps.'),
    list, table,
    h('div', { class: 'buttons' },
      btn('All asphalt', () => set((mm) => mm.track.nodes.forEach((n) => { n.surface = 'asphalt'; }))),
      Object.keys(m.surfaces || {}).length ? btn('Reset values', () => set((mm) => { mm.surfaces = {}; })) : null));
}

function scaleTrack(k) {
  set((m) => {
    for (const n of m.track.nodes) { n.p[0] = round2(n.p[0] * k); n.p[2] = round2(n.p[2] * k); }
    for (const o of m.objects) { o.p[0] = round2(o.p[0] * k); o.p[2] = round2(o.p[2] * k); }
    if (m.ai.custom) for (const n of m.ai.custom) { n.p[0] = round2(n.p[0] * k); n.p[2] = round2(n.p[2] * k); }
    m.track.start *= k;
    for (const z of m.ai.zones) { z.from = Math.round(z.from * k); z.to = Math.round(z.to * k); }
  });
}

function aiPanel(m) {
  const a = m.ai;
  const out = [
    section('AI path',
      h('p', { class: 'muted' }, a.custom ? `Hand-drawn: ${a.custom.length} nodes (cyan diamonds). Use the AI tool (3) to add and move them.` : 'The bots follow the road, keeping the margin off each edge.'),
      a.custom ? null : slider('Margin', () => a.margin, (mm, v) => { mm.ai.margin = v; }, { min: 0, max: 12, step: 0.5, unit: 'm', title: 'How far the bots keep off each edge of the road.' }),
      slider('Waypoint spacing', () => a.spacing, (mm, v) => { mm.ai.spacing = v; }, { min: 8, max: 30, step: 1, unit: 'm', title: 'Bots aim about 1.5 waypoints ahead. Shorter: they follow tight bends closely. Longer: smoother, but they cut corners.' }),
      slider('Height weight', () => a.heightWeight, (mm, v) => { mm.ai.heightWeight = v; }, { min: 1, max: 10, step: 0.5, title: 'With roads above each other (bridges, stacked levels), heights count this many times over when the game works out where a car is. Raise it if laps or AI get confused under a bridge.' }),
      h('div', { class: 'buttons' },
        a.custom ? btn('Follow the road', () => set((mm) => { mm.ai.custom = null; })) : btn('Draw my own path', () => { set((mm) => { mm.ai.custom = customFromRoad(mm, road); }); setTool('ai'); }))),
    section('Preview',
      h('p', { class: 'muted' }, 'Coloured line: an estimate of the bots\' line and speed (green flat out, red braking). The cubes are the waypoints they get. The game plans its own line from these; this shows where trouble will be, not exactly what they do.'),
      analysis ? h('p', {}, `Estimated AI lap: ${analysis.lapTime.toFixed(1)} s, ${analysis.waypoints.length} waypoints.`) : null,
      h('p', { class: 'muted' }, 'Show or hide them with the View menu, bottom left of the 3D view.')),
  ];
  const zones = section('Zones',
    h('p', { class: 'muted' }, 'Stretches of road where the bots plan with less grip (they brake earlier: orange), or may jump (no slowing for the crest, no random drops: pink). Zones tool (5): click the road twice.'));
  a.zones.forEach((z, zi) => {
    const selected = sel?.kind === 'zone' && sel.index === zi;
    const at = (fn) => (mm, v) => fn(mm.ai.zones[zi], v);
    zones.append(h('div', { class: 'zone' + (selected ? ' on' : ''), onclick: () => { if (!selected) select({ kind: 'zone', index: zi }); } },
      h('b', {}, `${z.jump ? 'Jump' : 'Slow'} zone ${zi + 1}`),
      slider('From', () => z.from, at((o, v) => { o.from = v; }), { min: 0, max: Math.round(road.end), unit: 'm' }),
      slider('To', () => z.to, at((o, v) => { o.to = v; }), { min: 0, max: Math.round(road.end), unit: 'm' }),
      slider('Grip', () => z.grip, at((o, v) => { o.grip = v; }), { min: 0.3, max: 1, step: 0.05 }),
      check('Jump', () => z.jump, at((o, v) => { o.jump = v; })),
      h('div', { class: 'buttons' }, btn('Delete', () => { set((mm) => mm.ai.zones.splice(zi, 1)); select(null); }, 'danger'))));
  });
  zones.append(h('div', { class: 'buttons' }, btn('Use the Zones tool', () => setTool('zones'))));
  out.push(zones);
  return out;
}

function terrainPanel(m) {
  const t = m.environment.terrain;
  const local = (label, key, opts) => {   // brush settings: not part of the map
    const r = h('input', { type: 'range', min: opts.min, max: opts.max, step: opts.step || 1, value: key.get() });
    const out = h('small', {}, `${key.get()}${opts.unit || ''}`);
    r.addEventListener('input', () => { key.set(parseFloat(r.value)); out.textContent = `${r.value}${opts.unit || ''}`; });
    return row(label, h('span', { class: 'slider' }, r, out), opts.title);
  };
  const out = [section('Terrain',
    h('p', { class: 'muted' }, 'Hills, valleys and banks to build the track into. Sculpt with the Terrain tool (6). Cars drive on it in the game, with the grip of whatever it is painted.'),
    check('Terrain', () => t.on, (mm, v) => {
      const tt = mm.environment.terrain;
      tt.on = v;
      if (v && !tt.heights) { const a = terrainAroundTrack(mm); Object.assign(tt, a); }
      setTimeout(renderPanel);   // the brush and shaping sections appear or go
    }, 'Off: the flat ground only.'))];
  if (!t.on) return out;
  const modeBtns = h('div', { class: 'buttons brushes' }, BRUSHES.map(([mode, label]) => btn(label, () => { setBrush(mode); if (tool !== 'terrain') setTool('terrain'); }, mode === brush.mode && tool === 'terrain' ? 'on' : '')));
  const paintSel = h('select', {}, surfaceOptions().map(([k, l]) => h('option', { value: k }, l)));
  paintSel.value = brush.surface;
  paintSel.addEventListener('change', () => { brush.surface = paintSel.value; status(); });
  out.push(section('Brush',
    modeBtns,
    local('Size', { get: () => brush.radius, set: (v) => { brush.radius = v; } }, { min: 4, max: 300, unit: ' m', title: '[ and ] change it too.' }),
    local('Strength', { get: () => brush.strength, set: (v) => { brush.strength = v; } }, { min: 0.05, max: 1, step: 0.05 }),
    row('Paint with', paintSel, 'Painting the road changes that section\'s surface; painting the terrain changes its patch.'),
    h('p', { class: 'muted' }, 'Raise / Lower: hold and drag (Shift does the opposite). Flatten: levels to the height where you first click. Smooth: rounds off steps.')));
  out.push(section('Shape it',
    local('Hill height', { get: () => brush.hills.height, set: (v) => { brush.hills.height = v; } }, { min: 2, max: 150, unit: ' m' }),
    local('Hill spread', { get: () => brush.hills.scale, set: (v) => { brush.hills.scale = v; } }, { min: 40, max: 800, step: 10, unit: ' m' }),
    h('div', { class: 'buttons' },
      btn('Make hills', () => terrainOp((f) => { brush.hills.seed = (brush.hills.seed * 16807) % 2147483647; f.hills(brush.hills.height, brush.hills.scale, brush.hills.seed); f.fitToRoad(road, brush.blend); }), 'primary'),
      btn('Fit to road', () => terrainOp((f) => f.fitToRoad(road, brush.blend))),
      btn('Flatten all', () => terrainOp((f) => f.h.fill(0))),
      btn('Unpaint all', () => terrainOp((f) => f.paint.fill(0))),
      btn('Objects onto the terrain', objectsOntoTerrain)),
    local('Fit blend', { get: () => brush.blend, set: (v) => { brush.blend = v; } }, { min: 4, max: 120, unit: ' m', title: 'Fit to road: how far from the road the ground blends back into the hills.' }),
    h('p', { class: 'muted' }, 'Fit to road lays the ground just under the road and its kerbs, and eases back to the hills either side. Make hills fits the road too. Where roads cross, it fits the lower one, so bridges stay clear.')));
  out.push(section('Area',
    slider('Size', () => t.size, (mm, v) => reshapeTerrain(mm, v, mm.environment.terrain.res, mm.environment.terrain.cx, mm.environment.terrain.cz), { min: 200, max: 6000, step: 100, unit: 'm', title: 'The side of the square. Shrinking it cuts off what is outside.' }),
    choice('Detail', [[64, 'Low (64)'], [128, 'Medium (128)'], [256, 'High (256)']], () => String(t.res), (mm, v) => reshapeTerrain(mm, mm.environment.terrain.size, parseInt(v), mm.environment.terrain.cx, mm.environment.terrain.cz), 'Cells across. More is finer, but a bigger map.json and more for the game to build.'),
    h('p', { class: 'muted' }, `One cell is ${(t.size / t.res).toFixed(1)} m.`),
    h('div', { class: 'buttons' }, btn('Centre on the track', () => set((mm) => { const a = terrainAroundTrack(mm); reshapeTerrain(mm, Math.max(a.size, mm.environment.terrain.size), mm.environment.terrain.res, a.cx, a.cz); })))));
  return out;
}

function worldPanel(m) {
  const e = m.environment;
  const audioName = store.audio ? store.audio.name : e.music;
  const file = h('input', { type: 'file', accept: '.ogg,.wav,audio/ogg,audio/wav', hidden: true });
  file.addEventListener('change', async () => {
    const f = file.files[0];
    if (!f) return;
    store.audio = { name: f.name.replace(/[^A-Za-z0-9._-]/g, '_'), bytes: await f.arrayBuffer() };
    set((mm) => { mm.environment.music = 'audio/' + store.audio.name; });
  });
  return [
    section('Sky and weather',
      choice('Weather', WEATHER, () => e.weather, (mm, v) => { mm.environment.weather = v; }),
      check('Headlights on', () => e.headlights, (mm, v) => { mm.environment.headlights = v; }),
      slider('Grip', () => e.grip, (mm, v) => { mm.environment.grip = v; }, { min: 0.5, max: 1.5, step: 0.05, unit: '×', title: 'Tyre grip for everyone: below 1 is slippery (ice, mud).' }),
      check('Fog', () => e.fog.on, (mm, v) => { mm.environment.fog.on = v; }),
      color('Fog colour', () => e.fog.color, (mm, v) => { mm.environment.fog.color = v; }),
      slider('Fog starts', () => e.fog.start, (mm, v) => { mm.environment.fog.start = v; }, { min: 0, max: 1000, step: 10, unit: 'm' }),
      slider('Fog ends', () => e.fog.end, (mm, v) => { mm.environment.fog.end = v; }, { min: 50, max: 4000, step: 10, unit: 'm' }),
      check('Host map\'s lighting', () => e.light.keepHost, (mm, v) => { mm.environment.light.keepHost = v; }, 'On: the sun and ambient light of the host map (Stadium). Off: your own.'),
      e.light.keepHost ? null : color('Sun', () => e.light.sun, (mm, v) => { mm.environment.light.sun = v; }),
      e.light.keepHost ? null : slider('Sun strength', () => e.light.sunIntensity, (mm, v) => { mm.environment.light.sunIntensity = v; }, { min: 0, max: 3, step: 0.05 }),
      e.light.keepHost ? null : color('Ambient', () => e.light.ambient, (mm, v) => { mm.environment.light.ambient = v; })),
    section('Ground',
      check('Ground', () => e.ground.visible, (mm, v) => { mm.environment.ground.visible = v; }, 'Off: nothing under the road. Cars that fall off reset.'),
      color('Colour', () => e.ground.color, (mm, v) => { mm.environment.ground.color = v; }),
      choice('Surface', surfaceOptions(), () => e.ground.surface || 'grass', (mm, v) => { mm.environment.ground.surface = v; }, 'How it drives, if cars get onto it.'),
      slider('Size', () => e.ground.size, (mm, v) => { mm.environment.ground.size = v; }, { min: 200, max: 10000, step: 50, unit: 'm' }),
      num('Height', () => e.ground.y, (mm, v) => { mm.environment.ground.y = v; }, { step: 0.5, unit: 'm' })),
    section('Music',
      h('p', { class: 'muted' }, audioName ? `Plays ${audioName.split('/').pop()} instead of the game's race songs.${store.audio ? '' : ' (The file itself is not in the editor: open the exported zip to keep it, or pick it again.)'}` : 'The game\'s own race songs. Pick an .ogg to give the map its own (only use music you have the rights to).'),
      file,
      h('div', { class: 'buttons' }, btn('Choose .ogg…', () => file.click()), audioName ? btn('Remove', () => { store.audio = null; set((mm) => { mm.environment.music = ''; }); }) : null)),
    section('Host map',
      choice('Built inside', [['StadiumAsh', 'Stadium (default)']], () => m.host, (mm, v) => { mm.host = v; }, 'The game map whose scene the map is built in: its sky, sun and start lights. Its own track and scenery are hidden.')),
  ];
}

function checkPanel() {
  const list = h('ul', { class: 'issues' });
  for (const it of issues) {
    const li = h('li', { class: it.level }, it.msg);
    if (it.node != null || it.prop != null || it.ai != null || it.slot != null || it.s != null) {
      li.classList.add('link');
      li.addEventListener('click', () => {
        if (it.node != null) select({ kind: 'node', index: it.node }, true);
        else if (it.prop != null) select({ kind: 'prop', index: it.prop }, true);
        else if (it.slot != null) select({ kind: 'slot', index: it.slot }, true);
        else if (it.ai != null) select({ kind: 'ai', index: it.ai }, true);
        else vp.focus(road.pointAt(it.s));
      });
    }
    list.append(li);
  }
  return [section('Check', list)];
}

// ---- top bar -------------------------------------------------------------------------------------------------------

function toast(msg) {
  const t = h('div', { class: 'toast' }, msg);
  $('#toasts').append(t);
  setTimeout(() => t.remove(), 4500);
}

async function doExport() {
  const errs = issues.filter((i) => i.level === 'error');
  if (errs.length && !confirmBox(`The map has ${errs.length} problem(s) (see Check). Export anyway?`)) return;
  try { await exportZip(store, road); toast('Exported. Unzip it into BepInEx/HalfGripMods (MapKit must be there too).'); }
  catch (e) { toast('Export failed: ' + e.message); console.error(e); }
}
function confirmBox(msg) { return window.confirm(msg); }

$('#btn-new').addEventListener('click', () => {
  if (!confirmBox('Start a new map? (The current one can be got back with Undo.)')) return;
  import('./model.js').then(({ newMap }) => { const m = newMap(); store.replace(m, newMeta(m.name), ''); vp.frame(new Curve(m.track.nodes, true)); });
});
$('#btn-open').addEventListener('click', () => $('#file-open').click());
$('#file-open').addEventListener('change', async (e) => {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f) return;
  try {
    const r = await importFile(f);
    store.replace(r.map, r.meta || newMeta(r.map.name), r.code, r.audio);
    vp.frame(new Curve(store.map.track.nodes, store.map.track.closed));
    toast('Opened ' + f.name);
  } catch (err) { toast('Could not open it: ' + err.message); console.error(err); }
});
$('#btn-export').addEventListener('click', doExport);
$('#btn-json').addEventListener('click', () => download(new Blob([toJson(store.map)], { type: 'application/json' }), 'map.json'));
$('#btn-undo').addEventListener('click', () => store.undo());
$('#btn-redo').addEventListener('click', () => store.redo());
$('#btn-drive').addEventListener('click', startDrive);
const SCRIPTED_EXAMPLES = new Set(['canyon']);
$('#examples').addEventListener('change', async (e) => {
  const name = e.target.value;
  e.target.value = '';
  if (!name) return;
  if (!confirmBox('Open the example? (Your map can be got back with Undo.)')) return;
  try {
    const m = normalize(await (await fetch(`examples/${name}.json`)).json());
    m.author = '';   // the example's author is not yours: exports would carry it
    const meta = newMeta(m.name);
    // Examples that show off scripting come with the script (the template, which spins the "Spinner" objects).
    store.replace(m, meta, SCRIPTED_EXAMPLES.has(name) ? customTemplate(meta, m) : '');
    vp.frame(new Curve(m.track.nodes, m.track.closed));
  } catch (err) { toast('Could not load the example: ' + err.message); }
});

function startDrive() {
  if (road.count < 4) { toast('Lay out a track first.'); return; }
  showTab('3d');
  select(null);
  drive.start(store.map, road, resolveGrid(store.map, road).find((s) => s.player));
  viewMenu.hidden = true;
  status();
}
drive.onStop = () => { viewMenu.hidden = false; vp.frame(road); status(); };
vp.onFrame = (dt) => { drive.update(dt); if (stroke) applyBrush(Math.min(dt, 0.05)); };

// Main tabs: 3D, Code, map.json, Help.
function showTab(t) {
  for (const b of document.querySelectorAll('#main-tabs [data-tab]')) b.classList.toggle('on', b.dataset.tab === t);
  for (const p of document.querySelectorAll('.tab-page')) p.classList.toggle('on', p.id === 'tab-' + t);
  if (t === 'code') code.show();
  if (t === 'json') $('#json-text').value = toJson(store.map);
  if (t === '3d') vp.resize();
}
for (const b of document.querySelectorAll('#main-tabs [data-tab]')) b.addEventListener('click', () => showTab(b.dataset.tab));
$('#json-apply').addEventListener('click', () => {
  try { const m = JSON.parse($('#json-text').value); store.replace(m, store.meta, store.code, store.audio); toast('map.json applied.'); }
  catch (e) { toast('Not valid JSON: ' + e.message); }
});
$('#version').textContent = 'MapKit ' + MAPKIT_VERSION;

window.addEventListener('beforeunload', () => { if (store.dirty) store.saveNow(); });

setTool('select');
rebuild();
vp.frame(road);

// First visit (nothing autosaved): start on the figure-eight example rather than a blank oval.
if (store.firstVisit) {
  fetch('examples/figure-eight.json').then((r) => r.json()).then((m) => {
    store.replace(m, newMeta('My Figure Eight'), '');
    store.map.name = 'My Figure Eight';
    store.map.author = '';
    store.undoStack.length = 0;
    store.scheduleSave();
    rebuild();
    vp.frame(road);
  }).catch(() => { /* offline from file: keep the oval */ });
}

// For debugging from the browser console.
window.mapkit = { store, vp, drive, get road() { return road; } };
