// The starting grid: the same sums as MapKit/src/Grid.cs. Slots are surface points with a heading (yaw, degrees, Unity's: 0 = +Z);
// cars are dropped from grid.lift metres above them.
import { LIFT } from './preview.js';

export const MAX_BOTS = 11;
export const GRID_LAYOUTS = [['staggered', 'Staggered, 2 lanes'], ['single', 'Single file'], ['rows', 'Side by side rows']];

// Every slot, front first: { p, yaw, player }.
export function resolveGrid(map, road) {
  const g = map.track.grid, start = map.track.start;
  if (g.custom && g.slots.length) {
    const list = g.slots.map((s) => ({ p: s.p, yaw: s.yaw, player: !!s.player }));
    if (!list.some((s) => s.player)) list[list.length - 1].player = true;
    else { let seen = false; for (const s of list) { if (s.player && seen) s.player = false; if (s.player) seen = true; } }
    return list;
  }
  const out = [];
  if (road.count < 2) return out;
  const total = Math.max(0, Math.min(MAX_BOTS, g.bots)) + 1;
  const across = g.layout === 'rows' ? Math.max(2, Math.min(4, g.across)) : g.layout === 'single' ? 1 : 2;
  for (let n = 0; n < total; n++) {
    let s, side;
    if (g.layout === 'staggered') {
      s = start - g.behind - g.gap * n;
      side = Math.min(6, road.widthAt(s) * 0.45) * (n % 2 === 0 ? -1 : 1);
    } else {
      const row = Math.floor(n / across), col = n % across;
      s = start - g.behind - g.gap * row;
      const lane = Math.min(7, road.widthAt(s) * 2 * 0.85 / across);
      side = (col - (across - 1) * 0.5) * lane;
    }
    const p = road.pointAt(s), r = road.rightAt(s), f = road.forwardAt(s);
    out.push({ p: [p[0] + r[0] * side, p[1] + r[1] * side + LIFT, p[2] + r[2] * side], yaw: Math.atan2(f[0], f[2]) * 180 / Math.PI, player: false });
  }
  out[g.playerAt === 'front' ? 0 : out.length - 1].player = true;
  return out;
}
