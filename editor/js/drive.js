// Test run: a plain marker block pushed round the map from a third-person view, to check the flow, the jump distances and the grid
// before going into the game. Deliberately nothing like the game: no car model, no game HUD, simple made-up handling. Speeds and
// gravity are in the game's units, so how far a jump carries is roughly right.
import * as THREE from 'three';
import { toThree, fromThree } from './preview.js';
import { GRAVITY } from './ai.js';

const TOP = 78, ACCEL = 30, BRAKE = 55, GRIP = 7, DRIFT_GRIP = 1.4, STEER = 2.1;

export class TestDrive {
  constructor(viewport, hud) {
    this.vp = viewport;
    this.hud = hud;
    this.keys = new Set();
    this.active = false;
    this.ray = new THREE.Raycaster();
    const down = (e) => { if (!this.active) return; this.keys.add(e.code); if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault(); if (e.code === 'Escape') this.stop(); if (e.code === 'KeyR') this.resetToRoad(); };
    const up = (e) => this.keys.delete(e.code);
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    this.onStop = null;
    // Set by the editor: (hit) => { name, grip, resistance } for what the marker stands on.
    this.surfaceOf = null;
    this.surface = { name: 'asphalt', grip: 1, resistance: 1 };
  }

  // slot: where the player starts ({ p, yaw }: the grid's player slot); without one, the back of a default grid.
  start(map, road, slot = null) {
    this.map = map;
    this.road = road;
    this.solids = this.vp.solids(map);
    this.floorY = Math.min(map.environment.ground.visible ? map.environment.ground.y : Infinity, ...road.P.map((p) => p[1]), this.vp.terrainMesh ? this.vp.terrainMesh.geometry.boundingBox.min.y : Infinity) - 40;
    if (!this.car) this.car = carMesh();
    this.vp.layers.drive.add(this.car);
    if (slot) this.placeAt(slot.p, slot.yaw);
    else this.place(map.track.start - 70, Math.min(6, road.widthAt(map.track.start - 70) * 0.45));
    this.active = true;
    // Only the map itself while driving: no handles, AI lines or zones.
    this.vp.driving = true;
    this.vp.applyVisibility();
    this.vp.orbit.enabled = false;
    this.vp.tc.detach();
    this.lap = { started: performance.now(), best: null, last: null, prevRel: null, halfway: false, count: 0 };
    this.hud.hidden = false;
  }

  place(s, side = 0) {
    const r = this.road;
    const p = r.pointAt(s), right = r.rightAt(s), f = r.forwardAt(s);
    const g = [p[0] + right[0] * side, p[1] + 1.5, p[2] + right[2] * side];
    this.pos = toThree(g);
    const ft = toThree(f);
    this.yaw = Math.atan2(ft.x, ft.z);
    this.vel = new THREE.Vector3();
    this.grounded = false;
  }

  placeAt(p, yaw) {
    this.pos = toThree([p[0], p[1] + 1.5, p[2]]);
    const ft = toThree([Math.sin(yaw * Math.PI / 180), 0, Math.cos(yaw * Math.PI / 180)]);
    this.yaw = Math.atan2(ft.x, ft.z);
    this.vel = new THREE.Vector3();
    this.grounded = false;
  }

  resetToRoad() {
    const s = this.road.project(fromThree(this.pos), this.map.ai.heightWeight);
    this.place(s);
  }

  stop() {
    if (!this.active) return;
    this.active = false;
    this.vp.layers.drive.remove(this.car);
    this.vp.driving = false;
    this.vp.applyVisibility();
    this.vp.orbit.enabled = true;
    this.hud.hidden = true;
    if (this.onStop) this.onStop();
  }

  castDown(from, length) {
    this.ray.set(from, new THREE.Vector3(0, -1, 0));
    this.ray.far = length;
    return this.ray.intersectObjects(this.solids.floor, true)[0] || null;
  }

  update(dt) {
    if (!this.active) return;
    const k = this.keys;
    const throttle = k.has('KeyW') || k.has('ArrowUp') ? 1 : 0;
    const brake = k.has('KeyS') || k.has('ArrowDown') ? 1 : 0;
    const steer = (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0) - (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0);
    const hand = k.has('Space');
    const f = new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    const r = new THREE.Vector3(-f.z, 0, f.x);   // three.js right of f... sign only matters for slip
    let fwd = this.vel.dot(f), lat = this.vel.dot(r), vy = this.vel.y;

    if (this.grounded) {
      // The surface: less grip slides more and brakes less; more resistance drags (a rough feel for it, not the game's sums).
      const g = this.surface.grip, drag = Math.max(0, this.surface.resistance - 1) * 0.35;
      if (throttle) fwd += ACCEL * Math.min(1, g * 1.1) * (1 - Math.max(0, fwd) / TOP) * dt;
      if (brake) fwd -= (fwd > 1 ? BRAKE * g : ACCEL * 0.5) * dt;
      if (!throttle && !brake) fwd -= fwd * 0.4 * dt;
      fwd -= fwd * drag * dt;
      fwd = Math.max(-20, fwd);
      lat *= Math.exp(-(hand ? DRIFT_GRIP : GRIP * g * g) * dt);
      if (hand) fwd -= fwd * 0.5 * dt;
      const turn = steer * STEER * Math.max(-1, Math.min(1, fwd / 10)) * (1 - 0.45 * Math.min(1, Math.abs(fwd) / TOP));
      this.yaw += turn * dt;
    } else {
      vy -= GRAVITY * dt;
      this.yaw += steer * 0.6 * dt;
    }
    const nf = new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw)), nr = new THREE.Vector3(-nf.z, 0, nf.x);
    this.vel.copy(nf).multiplyScalar(fwd).addScaledVector(nr, lat);
    this.vel.y = vy;

    // Bounce off walls, barriers and solid props.
    const flat = new THREE.Vector3(this.vel.x, 0, this.vel.z);
    const speed = flat.length();
    if (speed > 0.1) {
      const dir = flat.clone().normalize();
      this.ray.set(this.pos.clone().add(new THREE.Vector3(0, 1.0, 0)), dir);
      this.ray.far = speed * dt + 4.6;
      const hit = this.ray.intersectObjects(this.solids.walls, true)[0];
      if (hit && hit.face) {
        const n = hit.face.normal.clone().transformDirection(hit.object.matrixWorld);
        const steep = Math.abs(n.y) < 0.6;   // a ramp's slope or a box's top is driven onto, not bounced off
        n.y = 0;
        if (steep && n.lengthSq() > 1e-4) {
          n.normalize();
          if (n.dot(dir) > 0) n.negate();
          const into = this.vel.dot(n);
          if (into < 0) {
            this.vel.addScaledVector(n, -into * 1.35);
            this.vel.multiplyScalar(0.7);
          }
        }
      }
    }

    const next = this.pos.clone().addScaledVector(this.vel, dt);
    const hit = this.castDown(next.clone().add(new THREE.Vector3(0, 3, 0)), 3 + (this.grounded ? 2.5 : 0.5) + Math.max(0, -this.vel.y * dt));
    if (hit) {
      const groundY = hit.point.y;
      const wasGrounded = this.grounded;
      if (next.y <= groundY + 0.05 || wasGrounded) {
        const slopeVy = (groundY - this.pos.y) / Math.max(dt, 1e-4);
        // The ground falls away faster than the car would fall: take off with the speed it had.
        if (wasGrounded && slopeVy < this.vel.y - GRAVITY * dt * 3 && groundY < next.y - 0.4) {
          this.grounded = false;
        } else {
          next.y = groundY;
          if (!wasGrounded && this.vel.y < -25) this.vel.multiplyScalar(0.85);   // a heavy landing
          this.vel.y = wasGrounded ? slopeVy : 0;
          this.grounded = true;
          this.normal = hit.face ? hit.face.normal.clone().transformDirection(hit.object.matrixWorld) : new THREE.Vector3(0, 1, 0);
          if (this.normal.y < 0) this.normal.negate();   // faces wound either way (the mirror flips them)
          if (this.surfaceOf) this.surface = this.surfaceOf(hit) || this.surface;
        }
      }
    } else {
      if (this.grounded) this.vel.y = Math.max(this.vel.y, 0);
      this.grounded = false;
    }
    this.pos.copy(next);
    if (this.pos.y < this.floorY) this.resetToRoad();

    // The car and the chase camera.
    this.car.position.copy(this.pos);
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), this.yaw);
    if (this.grounded && this.normal) {
      const tilt = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), this.normal);
      q.premultiply(tilt);
    }
    this.car.quaternion.slerp(q, Math.min(1, dt * 12));
    const cam = this.vp.camera;
    const behind = this.pos.clone().addScaledVector(nf, -20).add(new THREE.Vector3(0, 7.5, 0));
    cam.position.lerp(behind, Math.min(1, dt * 5));
    cam.lookAt(this.pos.clone().add(new THREE.Vector3(0, 2.5, 0)).addScaledVector(nf, 6));

    this.timeLap();
    const ups = Math.round(new THREE.Vector3(this.vel.x, 0, this.vel.z).length());
    const fmt = (t) => (t == null ? '--' : (t / 1000).toFixed(1) + ' s');
    this.hud.innerHTML = `TEST RUN (editor marker, not game handling)<br>${ups} u/s &middot; ${this.surface.name} &middot; lap ${this.lap.count + 1}: ${fmt(performance.now() - this.lap.started)} &middot; last ${fmt(this.lap.last)} &middot; best ${fmt(this.lap.best)}<br><small>W/S or arrows, A/D steer, Space slide, R back on the road, Esc to stop</small>`;
  }

  timeLap() {
    const road = this.road;
    if (!road.closed) return;
    const s = road.project(fromThree(this.pos), this.map.ai.heightWeight);
    const L = road.length, rel = ((s - this.map.track.start) % L + L) % L;
    const l = this.lap;
    if (rel > L * 0.4 && rel < L * 0.6) l.halfway = true;
    if (l.prevRel != null && l.prevRel > L - 60 && rel < 60 && l.halfway) {
      const t = performance.now() - l.started;
      l.last = t; l.best = l.best == null ? t : Math.min(l.best, t);
      l.started = performance.now(); l.halfway = false; l.count++;
    }
    l.prevRel = rel;
  }
}

// A plain marker, not a car: a flat block in the editor's handle colour with an arrow on top showing which way it faces.
function carMesh() {
  const g = new THREE.Group();
  const block = new THREE.Mesh(new THREE.BoxGeometry(3.6, 1.6, 8), new THREE.MeshBasicMaterial({ color: '#22d3ee', transparent: true, opacity: 0.85 }));
  block.position.y = 1.2;
  const edges = new THREE.LineSegments(new THREE.EdgesGeometry(block.geometry), new THREE.LineBasicMaterial({ color: '#0b3b44' }));
  edges.position.copy(block.position);
  const arrowShape = new THREE.Shape([new THREE.Vector2(0, 3.4), new THREE.Vector2(1.5, 0.4), new THREE.Vector2(-1.5, 0.4)]);
  const arrow = new THREE.Mesh(new THREE.ShapeGeometry(arrowShape), new THREE.MeshBasicMaterial({ color: '#ffffff', side: THREE.DoubleSide }));
  arrow.rotation.x = Math.PI / 2;
  arrow.position.y = 2.05;
  g.add(block, edges, arrow);
  return g;
}
