// The map being edited: map.json as a plain object (the same shape MapKit reads, see docs/FORMAT.md), plus the mod's details
// (meta: mod.json) and its code (src/Custom.cs). Every change goes through the store, which keeps undo history and autosaves.

export const FORMAT = 1;
export const GAME_VERSION = '0.419';
export const TOOLS_VERSION = '1.0.6';
export const MAPKIT_VERSION = '1.0.0';

export const EDGES = ['none', 'kerb', 'barrier', 'wall', 'kerb+barrier', 'kerb+wall'];
export const WEATHER = ['clear', 'rain', 'snow', 'ash'];

// What a car drives on: the game's own values for its maps' surfaces (ice is MapKit's). The same table as MapKit/src/Surfaces.cs.
// grip: cornering and braking, resistance: rolling drag, suspension: ride height offset, offroad: off-road tyre sounds.
export const SURFACES = {
  asphalt:  { label: 'Asphalt',  grip: 1.0,  resistance: 1.0, suspension: 0.1,   offroad: false, color: '#333338' },
  dirt:     { label: 'Dirt',     grip: 0.7,  resistance: 2.0, suspension: 0.1,   offroad: true,  color: '#7a5c3e' },
  grass:    { label: 'Grass',    grip: 0.8,  resistance: 1.1, suspension: -0.02, offroad: true,  color: '#4f7a35' },
  snow:     { label: 'Snow',     grip: 0.7,  resistance: 1.0, suspension: -0.12, offroad: true,  color: '#e6edf2' },
  hardpack: { label: 'Hardpack', grip: 0.9,  resistance: 0.3, suspension: -0.1,  offroad: true,  color: '#a08a6a' },
  ice:      { label: 'Ice',      grip: 0.45, resistance: 0.9, suspension: -0.1,  offroad: false, color: '#bfe3f0' },
};

// A surface with the map's own changes ("surfaces" in map.json) on top of the preset.
export function surfaceOf(map, name) {
  const base = SURFACES[name] || SURFACES.asphalt;
  return { ...base, ...((map.surfaces || {})[name] || {}), name: SURFACES[name] ? name : 'asphalt' };
}

// Defaults: the same as MapKit/src/MapData.cs.
export function defaultNode(p) { return { p: p.map(round2), w: 12, bank: 0, l: 'kerb', r: 'kerb', surface: 'asphalt' }; }

export const PROP_TYPES = {
  box:      { label: 'Box',             s: [6, 3, 6],    color: '#8a8a86', solid: true },
  ramp:     { label: 'Ramp',            s: [10, 3, 16],  color: '#b0a070', solid: true },
  cylinder: { label: 'Pillar',          s: [3, 8, 3],    color: '#9a9a96', solid: true },
  cone:     { label: 'Traffic cone',    s: [1, 1.6, 1],  color: '#ff6a10', solid: false },
  tyres:    { label: 'Tyre stack',      s: [2.4, 2.1, 2.4], color: '#1b1b1b', solid: true },
  tree:     { label: 'Tree',            s: [9, 18, 9],   color: '#3d6b2f', solid: true },
  rock:     { label: 'Boulder',         s: [8, 5, 7],    color: '#77736c', solid: true },
  sign:     { label: 'Sign',            s: [12, 5, 0.4], color: '#202028', solid: true, text: 'HALF GRIP' },
  light:    { label: 'Light',           s: [1, 1, 1],    color: '#ffd9a0', range: 30, intensity: 3 },
  barrel:   { label: 'Explosive barrel (game)', s: [1, 1, 1], color: '#c03020' },
  wreck:    { label: 'Wrecked car (game)',      s: [1, 1, 1], color: '#6a4a30' },
  reset:    { label: 'Reset zone',      s: [60, 1, 60],  color: '#40a0ff', to: 0 },
};

export function defaultProp(type, p) {
  const d = PROP_TYPES[type];
  const o = { type, name: '', p: p.map(round2), rot: [0, 0, 0], s: d.s.slice(), color: d.color };
  if (d.solid !== undefined) o.solid = d.solid;
  if (d.text) o.text = d.text;
  if (d.range) { o.range = d.range; o.intensity = d.intensity; }
  if (type === 'reset') o.to = d.to;
  if (type === 'wreck' || type === 'rock') o.seed = Math.floor(Math.random() * 1e6) + 1;
  return o;
}

export function round2(v) { return Math.round(v * 100) / 100; }

export function newMap() {
  // A simple oval to start from.
  const nodes = [];
  const n = 10, rx = 220, rz = 110;
  for (let i = 0; i < n; i++) {
    const a = -i / n * Math.PI * 2;
    nodes.push(defaultNode([Math.cos(a) * rx, 0, Math.sin(a) * rz]));
  }
  return normalize({ name: 'My Map', track: { nodes } });
}

export function newMeta(name) {
  return { id: slug(name || 'mymap'), version: '1.0.0', author: '', description: 'A race map made with Half Grip MapKit.' };
}

export function slug(name) {
  const s = String(name).toLowerCase().replace(/[^a-z0-9]+/g, '');
  return s || 'mymap';
}

export function folderName(name) {
  const s = String(name).replace(/[^A-Za-z0-9]+/g, ' ').trim().split(' ').map((w) => w[0].toUpperCase() + w.slice(1)).join('');
  return s || 'MyMap';
}

const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);

function merge(defaults, raw) {
  const out = {};
  for (const k of Object.keys(defaults)) {
    const d = defaults[k], r = raw ? raw[k] : undefined;
    if (isObj(d)) out[k] = merge(d, isObj(r) ? r : {});
    else out[k] = r === undefined || r === null ? (Array.isArray(d) ? d.slice() : d) : r;
  }
  if (raw) for (const k of Object.keys(raw)) if (!(k in out)) out[k] = raw[k];
  return out;
}

// Fills in every default, so the rest of the editor can rely on every field being there.
export function normalize(raw) {
  const m = merge({
    format: FORMAT,
    name: 'My Map',
    author: '',
    host: 'StadiumAsh',
    benchmark: 1,
    icon: 'map_icon.png',
    environment: {
      ground: { visible: true, size: 3000, y: 0, color: '#5c6645', surface: 'grass' },
      terrain: { on: false, size: 2000, res: 128, cx: 0, cz: 0, heights: '', paint: '', surfaces: ['grass', 'dirt', 'hardpack', 'snow', 'asphalt', 'ice'] },
      weather: 'clear',
      fog: { on: true, color: '#9ea8b3', start: 80, end: 1400 },
      light: { keepHost: true, sun: '#fff5e0', sunIntensity: 1, ambient: '#8c949e' },
      headlights: false,
      grip: 1,
      music: '',
    },
    track: {
      closed: true, thickness: 0.8, start: 0, centerLine: true, supports: true,
      colors: { road: '#333338', line: '#ebebdb', kerbA: '#cc1f1f', kerbB: '#f0f0f0', barrier: '#c7c7c2', wall: '#857f78', support: '#8c8c87' },
      nodes: [],
      // The starting grid (editor/js/grid.js, MapKit/src/Grid.cs).
      grid: { layout: 'staggered', across: 3, bots: 5, behind: 10, gap: 12, lift: 1.5, playerAt: 'back', custom: false, slots: [] },
    },
    ai: { margin: 3, spacing: 16, heightWeight: 3, custom: null, zones: [] },
    surfaces: {},
    objects: [],
    custom: {},
  }, raw || {});
  m.track.grid.slots = (m.track.grid.slots || []).map((g) => ({ yaw: 0, player: false, ...g, p: vec(g.p) }));
  m.track.nodes = (m.track.nodes || []).map((n) => ({ ...defaultNode([0, 0, 0]), ...n, p: vec(n.p) }));
  if (Array.isArray(m.ai.custom)) m.ai.custom = m.ai.custom.map((n) => ({ w: 5, bank: 0, ...n, p: vec(n.p) }));
  else m.ai.custom = null;
  m.ai.zones = (m.ai.zones || []).map((z) => ({ from: 0, to: 50, grip: 1, jump: false, ...z }));
  m.objects = (m.objects || []).map((o) => {
    const d = PROP_TYPES[o.type] || PROP_TYPES.box;
    return { name: '', rot: [0, 0, 0], s: d.s.slice(), color: d.color, ...o, p: vec(o.p), rot: vec(o.rot), s: vec(o.s, d.s) };
  });
  m.format = FORMAT;
  return m;
}

function vec(v, d = [0, 0, 0]) {
  return Array.isArray(v) && v.length >= 3 ? [Number(v[0]) || 0, Number(v[1]) || 0, Number(v[2]) || 0] : d.slice();
}

// The map as map.json: ai.custom left out when there is none.
export function toJson(map) {
  const m = JSON.parse(JSON.stringify(map));
  if (!m.ai.custom) delete m.ai.custom;
  return JSON.stringify(m, null, 1);
}

// ---- store with undo ---------------------------------------------------------------------------------------------

const AUTOSAVE = 'halfgrip-mapkit-autosave-v1';

export class Store {
  constructor() {
    this.listeners = [];
    this.undoStack = [];
    this.redoStack = [];
    this.audio = null;      // { name, bytes: ArrayBuffer } - not autosaved
    this.dirty = false;
    const saved = this.loadAutosave();
    this.firstVisit = !saved;   // the editor then opens the figure-eight example (app.js)
    if (saved) {
      this.map = normalize(saved.map);
      this.meta = { ...newMeta(this.map.name), ...saved.meta };
      this.code = saved.code ?? '';
    } else {
      this.map = newMap();
      this.meta = newMeta(this.map.name);
      this.code = '';
    }
  }

  on(fn) { this.listeners.push(fn); }
  emit(what) { for (const fn of this.listeners) fn(what); }

  snapshot() { return JSON.stringify({ map: this.map, meta: this.meta, code: this.code }); }

  restore(json) {
    const s = JSON.parse(json);
    this.map = normalize(s.map); this.meta = s.meta; this.code = s.code;
  }

  // Remember the state before a change, for undo. Call once per user action (once per drag, not per frame).
  checkpoint() {
    this.undoStack.push(this.snapshot());
    if (this.undoStack.length > 200) this.undoStack.shift();
    this.redoStack.length = 0;
  }

  // Change the map: fn edits it in place. checkpoint=false while dragging (the drag took one at its start).
  change(fn, { checkpoint = true, what = 'map' } = {}) {
    if (checkpoint) this.checkpoint();
    fn(this.map, this);
    this.dirty = true;
    this.scheduleSave();
    this.emit(what);
  }

  undo() {
    if (!this.undoStack.length) return;
    this.redoStack.push(this.snapshot());
    this.restore(this.undoStack.pop());
    this.scheduleSave();
    this.emit('all');
  }

  redo() {
    if (!this.redoStack.length) return;
    this.undoStack.push(this.snapshot());
    this.restore(this.redoStack.pop());
    this.scheduleSave();
    this.emit('all');
  }

  replace(map, meta, code, audio = null) {
    this.checkpoint();
    this.map = normalize(map);
    this.meta = { ...newMeta(this.map.name), ...(meta || {}) };
    this.code = code || '';
    this.audio = audio;
    this.scheduleSave();
    this.emit('all');
  }

  scheduleSave() {
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.saveNow(), 400);
  }

  saveNow() {
    clearTimeout(this.saveTimer);
    try { localStorage.setItem(AUTOSAVE, JSON.stringify({ map: this.map, meta: this.meta, code: this.code })); } catch (e) { /* full or blocked */ }
  }

  loadAutosave() {
    try { const s = localStorage.getItem(AUTOSAVE); return s ? JSON.parse(s) : null; } catch (e) { return null; }
  }
}
