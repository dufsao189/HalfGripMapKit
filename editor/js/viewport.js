// The 3D view: renderer, camera and controls, and the scene built from the map (track, props, handles, AI and zone overlays).
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/OrbitControls.js';
import { TransformControls } from 'three/addons/TransformControls.js';
import { buildTrack, buildGround, buildProp, toThree, Tris, mat, LIFT, SOLID_TYPES } from './preview.js';
import { V } from './curve.js';
import { within } from './ai.js';
import { resolveGrid } from './grid.js';

const VIS_KEY = 'halfgrip-mapkit-view-v1';
const VIS_DEFAULTS = {};
// The editor's markings, hidden during a test run.
const EDITOR_ONLY = new Set(['handles', 'aiHandles', 'marks', 'arrows', 'gridSlots', 'aiCorridor', 'aiWaypoints', 'aiLine', 'zones']);

// A number on a little dark disc, always facing the camera, for the grid slots.
function numberSprite(text, color) {
  const cv = document.createElement('canvas'); cv.width = cv.height = 64;
  const x = cv.getContext('2d');
  x.fillStyle = '#0b0d10cc'; x.beginPath(); x.arc(32, 32, 28, 0, Math.PI * 2); x.fill();
  x.strokeStyle = color; x.lineWidth = 4; x.stroke();
  x.fillStyle = color; x.font = 'bold 34px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(text, 32, 34);
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(cv), depthTest: false, transparent: true }));
  sp.scale.set(3.2, 3.2, 1);
  sp.renderOrder = 12;
  return sp;
}

export class Viewport {
  constructor(host) {
    this.host = host;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
    this.renderer.shadowMap.enabled = false;
    host.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#9ea8b3');
    this.camera = new THREE.PerspectiveCamera(55, 1, 0.5, 20000);
    this.camera.position.set(0, 420, 380);
    this.orbit = new OrbitControls(this.camera, this.renderer.domElement);
    this.orbit.enableDamping = true;
    this.orbit.dampingFactor = 0.15;
    this.orbit.maxPolarAngle = Math.PI * 0.495;
    this.orbit.screenSpacePanning = false;
    this.orbit.mouseButtons = { LEFT: null, MIDDLE: THREE.MOUSE.PAN, RIGHT: THREE.MOUSE.ROTATE };
    this.orbit.zoomToCursor = true;

    this.hemi = new THREE.HemisphereLight('#dfe8f0', '#59614a', 1.6);
    this.sun = new THREE.DirectionalLight('#fff5e0', 2.2);
    this.sun.position.set(300, 600, 200);
    this.scene.add(this.hemi, this.sun);

    this.grid = new THREE.GridHelper(4000, 200, '#55606a', '#6f7a84');
    this.grid.material.transparent = true;
    this.grid.material.opacity = 0.35;
    this.grid.position.y = 0.02;
    this.scene.add(this.grid);

    this.layers = {};
    for (const name of ['ground', 'terrain', 'track', 'props', 'zones', 'aiCorridor', 'aiWaypoints', 'aiLine', 'handles', 'aiHandles', 'marks', 'arrows', 'gridSlots', 'drive']) {
      const g = new THREE.Group(); g.name = name; this.layers[name] = g; this.scene.add(g);
    }

    this.tc = new TransformControls(this.camera, this.renderer.domElement);
    this.tc.setSize(0.9);
    this.tc.addEventListener('dragging-changed', (e) => { this.orbit.enabled = !e.value; });
    this.scene.add(this.tc.getHelper());

    this.raycaster = new THREE.Raycaster();
    this.clock = new THREE.Clock();
    this.onFrame = null;
    // What is shown (the View menu): layer names, plus 'type:<prop type>' for each kind of object. Kept between visits.
    this.vis = { ...VIS_DEFAULTS };
    try { Object.assign(this.vis, JSON.parse(localStorage.getItem(VIS_KEY) || '{}')); } catch (e) { /* defaults */ }
    this.driving = false;   // the test run hides the editor's own markings whatever the menu says
    this.applyVisibility();
    new ResizeObserver(() => this.resize()).observe(host);
    this.resize();
    const loop = () => {
      requestAnimationFrame(loop);
      const dt = Math.min(0.05, this.clock.getDelta());
      if (this.onFrame) this.onFrame(dt);
      if (this.orbit.enabled) this.orbit.update();
      this.renderer.render(this.scene, this.camera);
    };
    loop();
  }

  resize() {
    const w = this.host.clientWidth, h = this.host.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  // Shows and hides the layers and objects as `vis` says.
  applyVisibility() {
    for (const [name, g] of Object.entries(this.layers)) {
      if (name === 'drive') continue;
      const on = this.vis[name] !== false;
      g.visible = on && !(this.driving && EDITOR_ONLY.has(name));
    }
    this.layers.marks.visible = this.layers.handles.visible;   // the stalks under raised nodes go with the nodes
    (this.propObjects || []).forEach((o, i) => { o.visible = this.vis['type:' + this.propTypes[i]] !== false; });
  }

  setVisible(key, on) {
    this.vis[key] = on;
    try { localStorage.setItem(VIS_KEY, JSON.stringify(this.vis)); } catch (e) { /* private mode */ }
    this.applyVisibility();
  }

  clear(name) {
    const g = this.layers[name];
    for (const c of [...g.children]) {
      g.remove(c);
      c.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material && o.material.map) o.material.map.dispose(); });
    }
  }

  // ---- building the scene from the map ----------------------------------------------------------------------

  setEnvironment(map) {
    const e = map.environment;
    const sky = new THREE.Color(e.fog.on ? e.fog.color : '#9ec4e8');
    this.scene.background = sky;
    this.scene.fog = e.fog.on ? new THREE.Fog(e.fog.color, e.fog.start * 2, e.fog.end * 2.5) : null;
    if (!e.light.keepHost) {
      this.sun.color.set(e.light.sun); this.sun.intensity = 2.2 * e.light.sunIntensity;
      this.hemi.color.set(e.light.ambient);
    } else {
      this.sun.color.set('#fff5e0'); this.sun.intensity = 2.2; this.hemi.color.set('#dfe8f0');
    }
    this.grid.position.y = e.ground.y + 0.02;
  }

  buildTrack(map, road, groundAt) {
    this.clear('track'); this.clear('ground');
    const built = buildTrack(map, road, groundAt);
    this.layers.track.add(built.group);
    const ground = buildGround(map, road);
    this.layers.ground.add(ground);
    this.drivable = [...built.drivable, ground];
    this.trackWalls = built.walls;
    this.roadMeshes = built.drivable;
  }

  buildProps(map) {
    this.clear('props');
    this.propObjects = map.objects.map((p, i) => { const o = buildProp(p, i); this.layers.props.add(o); return o; });
    this.propTypes = map.objects.map((p) => p.type);
    this.applyVisibility();
  }

  // The terrain mesh (built and kept up to date by the Field in terrain.js), or nothing.
  setTerrain(mesh) {
    for (const c of [...this.layers.terrain.children]) { this.layers.terrain.remove(c); if (c !== mesh && c.geometry) c.geometry.dispose(); }
    this.terrainMesh = mesh || null;
    if (mesh) { mesh.userData.surface = 'terrain'; this.layers.terrain.add(mesh); }
  }

  // The ring that shows the terrain brush.
  brush(p, radius) {
    if (!this.brushRing) {
      const pts = [];
      for (let k = 0; k <= 64; k++) pts.push(new THREE.Vector3(Math.cos(k / 64 * Math.PI * 2), 0, Math.sin(k / 64 * Math.PI * 2)));
      this.brushRing = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: '#ffdd33', depthTest: false, transparent: true }));
      this.brushRing.renderOrder = 20;
      this.scene.add(this.brushRing);
    }
    this.brushRing.visible = !!p;
    if (p) { this.brushRing.position.copy(p).add(new THREE.Vector3(0, 0.5, 0)); this.brushRing.scale.set(radius, 1, radius); }
  }

  // Solid things for test drive: what a car stands on, and what it bounces off.
  solids(map) {
    const props = (this.propObjects || []).filter((o, i) => SOLID_TYPES.has(map.objects[i].type) && map.objects[i].solid !== false);
    const floor = [...this.drivable, ...props];
    if (this.terrainMesh) floor.push(this.terrainMesh);
    return { floor, walls: [...this.trackWalls, ...props] };
  }

  buildHandles(map, road, sel) {
    for (const n of ['handles', 'aiHandles', 'marks', 'arrows', 'gridSlots']) this.clear(n);
    this.nodeHandles = [];
    this.aiHandles = [];
    const nodes = map.track.nodes;
    nodes.forEach((n, i) => {
      const selected = sel && sel.kind === 'node' && sel.index === i;
      const color = selected ? '#ffdd33' : i === 0 ? '#33dd77' : '#ffffff';
      const r = Math.max(1.6, Math.min(4, n.w * 0.22));
      const m = new THREE.Mesh(new THREE.SphereGeometry(r, 16, 12), new THREE.MeshBasicMaterial({ color, depthTest: false, transparent: true, opacity: 0.9 }));
      m.renderOrder = 10;
      m.position.copy(toThree(n.p)).add(new THREE.Vector3(0, 1.5, 0));
      m.userData = { kind: 'node', index: i };
      this.layers.handles.add(m);
      this.nodeHandles.push(m);
      // A stalk to the ground, so raised nodes read as raised.
      const gy = map.environment.ground.y;
      if (n.p[1] - gy > 1) {
        const stalk = new THREE.Line(new THREE.BufferGeometry().setFromPoints([toThree([n.p[0], gy, n.p[2]]), toThree(n.p)]), new THREE.LineBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.5 }));
        this.layers.marks.add(stalk);
      }
    });
    if (map.ai.custom) {
      map.ai.custom.forEach((n, i) => {
        const selected = sel && sel.kind === 'ai' && sel.index === i;
        const m = new THREE.Mesh(new THREE.OctahedronGeometry(2.2), new THREE.MeshBasicMaterial({ color: selected ? '#ffdd33' : '#22d3ee', depthTest: false, transparent: true, opacity: 0.9 }));
        m.renderOrder = 10;
        m.position.copy(toThree(n.p)).add(new THREE.Vector3(0, 2.5, 0));
        m.userData = { kind: 'ai', index: i };
        this.layers.aiHandles.add(m);
        this.aiHandles.push(m);
      });
    }
    if (road.count < 2) return;
    // Direction arrows every 60 m, and the grid's six slots behind the start line.
    const arrows = new Tris();
    for (let s = 30; s < road.end; s += 60) {
      const p = V.add(road.pointAt(s), V.mul(road.upAt(s), LIFT + 0.12)), f = road.forwardAt(s), r = road.rightAt(s);
      const w = Math.min(4, road.widthAt(s) * 0.3);
      arrows.tri(V.add(p, V.mul(f, 4)), V.add(V.sub(p, V.mul(f, 2)), V.mul(r, w)), V.sub(V.sub(p, V.mul(f, 2)), V.mul(r, w)), [0, 1, 0]);
    }
    const am = new THREE.Mesh(arrows.geometry(), mat('#ffe066', { unlit: true, opacity: 0.85 }));
    this.layers.arrows.add(am);
    this.buildGrid(map, road, sel);
  }

  // The starting grid: a car-sized box per slot with its number (1 at the front) and an arrow; the player's is green.
  buildGrid(map, road, sel) {
    this.clear('gridSlots');
    this.slotHandles = [];
    const custom = map.track.grid.custom;
    resolveGrid(map, road).forEach((sl, i) => {
      const selected = sel && sel.kind === 'slot' && sel.index === i;
      const color = selected ? '#ffdd33' : sl.player ? '#33dd77' : '#ffffff';
      const g = new THREE.Group();
      const box = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.3, 9.2), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: custom || selected ? 0.55 : 0.35, depthWrite: false }));
      box.position.y = 0.2;
      const edges = new THREE.LineSegments(new THREE.EdgesGeometry(box.geometry), new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.9 }));
      edges.position.copy(box.position);
      const arrow = new THREE.Mesh(new THREE.ShapeGeometry(new THREE.Shape([new THREE.Vector2(0, 3.8), new THREE.Vector2(1.4, 1.4), new THREE.Vector2(-1.4, 1.4)])), new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, transparent: true, opacity: 0.9, depthWrite: false }));
      arrow.rotation.x = -Math.PI / 2;   // the shape's +Y becomes local -Z: forward (Unity +Z after the mirror)
      arrow.position.y = 0.4;
      const label = numberSprite(sl.player ? 'P' : String(i + 1), color);
      label.position.y = 3;
      g.add(box, edges, arrow, label);
      g.position.copy(toThree(sl.p));
      g.rotation.y = -sl.yaw * Math.PI / 180;
      g.userData = { kind: 'slot', index: i };
      for (const c of g.children) c.userData = g.userData;
      this.layers.gridSlots.add(g);
      this.slotHandles.push(g);
    });
  }

  buildAi(map, road, analysis) {
    for (const n of ['aiCorridor', 'aiWaypoints', 'aiLine']) this.clear(n);
    if (!analysis) return;
    const up = new THREE.Vector3(0, 0.5, 0);
    // Corridor: the room either side of the AI path.
    const { curve, custom } = analysis;
    const keep = custom ? 0 : map.ai.margin;
    const left = [], right = [];
    for (let s = 0; s <= curve.end; s += 3) {
      const p = curve.pointAt(s), r = curve.rightAt(s), w = Math.max(1.5, curve.widthAt(s) - keep);
      left.push(toThree(V.sub(p, V.mul(r, w))).add(up)); right.push(toThree(V.add(p, V.mul(r, w))).add(up));
    }
    const edge = new THREE.LineDashedMaterial({ color: '#22d3ee', dashSize: 3, gapSize: 3 });
    for (const pts of [left, right]) {
      const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), edge);
      l.computeLineDistances();
      this.layers.aiCorridor.add(l);
    }
    // Waypoints.
    const wp = new THREE.Group();
    for (const w of analysis.waypoints) {
      const d = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.8, 0.8), new THREE.MeshBasicMaterial({ color: w.jump ? '#ff40c0' : w.grip < 1 ? '#ff9a2e' : '#22d3ee' }));
      d.position.copy(toThree(w.p)).add(up);
      wp.add(d);
    }
    this.layers.aiWaypoints.add(wp);
    // Racing line coloured by speed: red slow, yellow, green fast.
    {
      const pts = [], cols = [];
      const n = analysis.line.length;
      for (let i = 0; i <= n; i++) {
        const k = i % n;
        pts.push(toThree(analysis.line[k]).add(new THREE.Vector3(0, 0.8, 0)));
        const t = Math.min(1, analysis.speeds[k] / analysis.top);
        const c = new THREE.Color().setHSL(0.33 * t, 0.95, 0.5);
        cols.push(c.r, c.g, c.b);
      }
      const g = new THREE.BufferGeometry().setFromPoints(pts);
      g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
      this.layers.aiLine.add(new THREE.Line(g, new THREE.LineBasicMaterial({ vertexColors: true, linewidth: 2 })));
    }
  }

  buildZones(map, road, sel) {
    this.clear('zones');
    if (road.count < 2) return;
    map.ai.zones.forEach((z, zi) => {
      const t = new Tris();
      const selected = sel && sel.kind === 'zone' && sel.index === zi;
      const span = road.closed ? ((z.to - z.from) % road.length + road.length) % road.length : Math.abs(z.to - z.from);
      const from = road.closed ? z.from : Math.min(z.from, z.to);
      for (let d = 0; d < span; d += 2) {
        const s0 = from + d, s1 = from + Math.min(span, d + 2);
        const lift = 0.25 + (selected ? 0.1 : 0);
        const pa = V.add(road.pointAt(s0), V.mul(road.upAt(s0), lift)), pb = V.add(road.pointAt(s1), V.mul(road.upAt(s1), lift));
        const ra = road.rightAt(s0), rb = road.rightAt(s1), wa = road.widthAt(s0), wb = road.widthAt(s1);
        t.quad(V.sub(pa, V.mul(ra, wa)), V.sub(pb, V.mul(rb, wb)), V.add(pb, V.mul(rb, wb)), V.add(pa, V.mul(ra, wa)), [0, 1, 0]);
      }
      const color = z.jump ? '#ff40c0' : '#ff9a2e';
      const m = new THREE.Mesh(t.geometry(), mat(color, { unlit: true, opacity: selected ? 0.55 : 0.3 }));
      m.userData = { kind: 'zone', index: zi };
      this.layers.zones.add(m);
    });
  }

  // ---- picking ------------------------------------------------------------------------------------------------

  ray(ev) {
    const r = this.renderer.domElement.getBoundingClientRect();
    const v = new THREE.Vector2(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(v, this.camera);
    return this.raycaster;
  }

  // The nearest of these under the pointer; hidden things (by the View menu or otherwise) are not hit.
  hit(ev, objects) {
    const shown = (o) => { for (let x = o; x; x = x.parent) if (!x.visible) return false; return true; };
    return this.ray(ev).intersectObjects(objects.filter(Boolean).filter(shown), true).find((h) => shown(h.object)) || null;
  }

  // Where the pointer meets the horizontal plane at height y.
  onPlane(ev, y) {
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -y);
    const out = new THREE.Vector3();
    return this.ray(ev).ray.intersectPlane(plane, out) ? out : null;
  }

  // ---- camera -------------------------------------------------------------------------------------------------

  frame(road) {
    if (!road || road.count < 2) return;
    const box = new THREE.Box3();
    for (const p of road.P) box.expandByPoint(toThree(p));
    const c = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3());
    const d = Math.max(size.x, size.z) * 0.9 + 60;
    this.orbit.target.copy(c);
    this.camera.position.set(c.x, c.y + d * 0.8, c.z + d * 0.75);
    this.camera.near = Math.max(0.5, d / 2000); this.camera.updateProjectionMatrix();
  }

  topView() {
    const t = this.orbit.target, d = this.camera.position.distanceTo(t);
    this.camera.position.set(t.x, t.y + d, t.z + 0.01);
  }

  focus(p) {
    const v = toThree(p), off = this.camera.position.clone().sub(this.orbit.target);
    if (off.length() > 220) off.setLength(220);
    this.orbit.target.copy(v);
    this.camera.position.copy(v).add(off);
  }
}

export { within };
