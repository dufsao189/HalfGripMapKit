// Export: the map as a ready-to-install HalfGripTools mod (a .zip with one folder in it), and import from such a zip or a map.json.
import { toJson, folderName, GAME_VERSION, TOOLS_VERSION, normalize } from './model.js';

/* global JSZip */

export function modJson(meta, map) {
  return JSON.stringify({
    id: meta.id,
    name: map.name,
    version: meta.version || '1.0.0',
    author: meta.author || map.author || '',
    description: meta.description || '',
    icon: 'icon.png',
    requires: ['mapkit'],
    gameVersion: GAME_VERSION,
    tools: TOOLS_VERSION,
  }, null, 2);
}

// The track's shape drawn small: 128 px for the mod manager, 20 px pixel art for the run map.
export function drawIcon(road, size, { pixel = false, bg = '#1d2026', fg = '#f2f2ea', accent = '#e8b030' } = {}) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const g = cv.getContext('2d');
  g.imageSmoothingEnabled = !pixel;
  if (!pixel) { g.fillStyle = bg; g.beginPath(); g.roundRect(0, 0, size, size, size * 0.18); g.fill(); }
  if (!road || road.count < 2) return cv;
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (const p of road.P) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); z0 = Math.min(z0, p[2]); z1 = Math.max(z1, p[2]); }
  const pad = pixel ? 2 : size * 0.14, span = Math.max(x1 - x0, z1 - z0, 1), k = (size - pad * 2) / span;
  const ox = (size - (x1 - x0) * k) / 2, oz = (size - (z1 - z0) * k) / 2;
  const X = (p) => ox + (p[0] - x0) * k, Y = (p) => size - (oz + (p[2] - z0) * k);
  if (pixel) {
    // Plot the line into a grid by hand so it stays crisp: one pixel wide, white, start marked.
    const img = g.createImageData(size, size);
    const put = (x, y, c) => { x = Math.round(x); y = Math.round(y); if (x < 0 || y < 0 || x >= size || y >= size) return; const o = (y * size + x) * 4; img.data[o] = c[0]; img.data[o + 1] = c[1]; img.data[o + 2] = c[2]; img.data[o + 3] = 255; };
    const n = road.count;
    for (let i = 0; i < (road.closed ? n : n - 1); i++) {
      const a = road.P[i], b = road.P[(i + 1) % n], steps = 4;
      for (let t = 0; t <= steps; t++) put(X(a) + (X(b) - X(a)) * t / steps - 0.5, Y(a) + (Y(b) - Y(a)) * t / steps - 0.5, [255, 255, 255]);
    }
    g.putImageData(img, 0, 0);
    return cv;
  }
  g.lineJoin = g.lineCap = 'round';
  g.strokeStyle = '#000'; g.lineWidth = size * 0.11;
  trace(g, road, X, Y); g.stroke();
  g.strokeStyle = fg; g.lineWidth = size * 0.06;
  trace(g, road, X, Y); g.stroke();
  const s = road.P[0];
  g.fillStyle = accent; g.beginPath(); g.arc(X(s), Y(s), size * 0.06, 0, Math.PI * 2); g.fill();
  return cv;
}

function trace(g, road, X, Y) {
  g.beginPath();
  road.P.forEach((p, i) => (i ? g.lineTo(X(p), Y(p)) : g.moveTo(X(p), Y(p))));
  if (road.closed) g.closePath();
}

const toBlob = (cv) => new Promise((res) => cv.toBlob(res, 'image/png'));

export async function exportZip(store, road) {
  const { map, meta, code } = store;
  const folder = folderName(map.name);
  const zip = new JSZip();
  const dir = zip.folder(folder);
  const out = JSON.parse(JSON.stringify(map));
  out.icon = 'map_icon.png';
  if (store.audio) out.environment.music = 'audio/' + store.audio.name;
  dir.file('mod.json', modJson(meta, map));
  dir.file('map.json', toJson(out));
  dir.file('icon.png', await toBlob(drawIcon(road, 128)));
  dir.file('map_icon.png', await toBlob(drawIcon(road, 20, { pixel: true })));
  if (code && code.trim()) dir.file('src/Custom.cs', code);
  if (store.audio) dir.file('audio/' + store.audio.name, store.audio.bytes);
  dir.file('README.txt', readme(map, meta, folder));
  const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
  download(blob, `${folder}-${meta.version || '1.0.0'}.zip`);
}

function readme(map, meta, folder) {
  return `${map.name}${meta.author ? ' by ' + meta.author : ''}
A race map for Half Grip, made with Half Grip MapKit.

To play it you need, in the game's BepInEx/HalfGripMods folder:
  MapKit/        (https://github.com/dufsao189/HalfGripMapKit, once)
  ${folder}/     (this folder)
It turns up on the run map like the game's own tracks. To try it straight away, set
  TestMode = ${meta.id}
in BepInEx/config/halfgrip.mapkit.cfg (MapKit's settings): every race is then on this map. Empty it again
for normal runs. The game also makes a halfgrip.${meta.id}.cfg for the map itself: that one stays empty, maps
have no settings of their own.
`;
}

export function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

// A .zip made by export (or any mod folder zipped), or a bare map.json.
export async function importFile(file) {
  if (/\.json$/i.test(file.name)) {
    const map = normalize(JSON.parse(await file.text()));
    return { map, meta: null, code: '', audio: null };
  }
  const zip = await JSZip.loadAsync(file);
  const mapFile = Object.values(zip.files).find((f) => /(^|\/)map\.json$/i.test(f.name));
  if (!mapFile) throw new Error('No map.json in that zip.');
  const base = mapFile.name.replace(/map\.json$/i, '');
  const map = normalize(JSON.parse(await mapFile.async('string')));
  let meta = null, code = '', audio = null;
  const modFile = zip.file(base + 'mod.json');
  if (modFile) {
    const m = JSON.parse(await modFile.async('string'));
    meta = { id: m.id, version: m.version, author: m.author, description: m.description };
  }
  const src = Object.values(zip.files).filter((f) => f.name.startsWith(base + 'src/') && f.name.endsWith('.cs'));
  if (src.length) code = (await Promise.all(src.map((f) => f.async('string')))).join('\n');
  if (map.environment.music) {
    const a = zip.file(base + map.environment.music);
    if (a) audio = { name: map.environment.music.split('/').pop(), bytes: await a.async('arraybuffer') };
  }
  return { map, meta, code, audio };
}
