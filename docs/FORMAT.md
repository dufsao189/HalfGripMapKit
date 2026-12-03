# map.json (format 1)

A MapKit map is a HalfGripTools mod folder:

```
MyMap/
  mod.json        HalfGripTools' manifest: "id", "name", "version", "requires": ["mapkit"], ...
  map.json        the map (this file)
  icon.png        128x128, shown in the mod manager
  map_icon.png    20x20 pixel art, shown on the run map (map.json "icon")
  src/*.cs        optional: the map's own code (see SCRIPTING.md)
  audio/*.ogg     optional: the map's own race song (map.json environment.music)
```

The editor writes every field. A hand-written map.json needs only what differs from the defaults below; anything missing or of the
wrong type falls back to its default. Coordinates are the game's: metres (game units), **y up**, left-handed (Unity). Colours are
`"#rrggbb"`. A distance "along the road" (`s`) is measured from the first track node, in the driving direction, on the road's
curve (see *The curve* below).

## Top level

| Field | Default | |
|---|---|---|
| `format` | `1` | MapKit refuses a format newer than it knows. |
| `name` | the mod id | Shown on the run map. |
| `author` | `""` | |
| `host` | `"StadiumAsh"` | The game map whose scene the map is built inside (sky, sun, start lights). Its own track and scenery are hidden. |
| `trackIndex` | `0` | `0`: a stable number from the mod id, 1000-8999. Other map mods use 20-41. |
| `benchmark` | `1` | Time objectives are the host's, scaled by lap length, times this. Lower is harder. |
| `icon` | `""` | A png in the map's folder for the run map. |
| `environment` | | below |
| `track` | | below |
| `ai` | | below |
| `objects` | `[]` | below |
| `custom` | `{}` | Anything; handed to the map's script. |

## environment

| Field | Default | |
|---|---|---|
| `weather` | `"clear"` | `clear`, `rain`, `snow`, `ash` |
| `fog.on` / `color` / `start` / `end` | `true`, `#9ea8b3`, `80`, `1400` | |
| `light.keepHost` | `true` | `false`: the three below replace the host's lighting. |
| `light.sun` / `sunIntensity` / `ambient` | `#fff5e0`, `1`, `#8c949e` | |
| `headlights` | `false` | Cars' headlights on. |
| `grip` | `1` | Tyre grip for everyone (0.2-2). |
| `music` | `""` | An `.ogg` (or `.wav`) in the map's folder, played instead of the race songs. |
| `ground.visible` / `size` / `y` / `color` | `true`, `3000`, `0`, `#5c6645` | A flat square of ground centred under the track. |
| `ground.surface` | `"grass"` | How the flat ground drives (see [surfaces](#surfaces)). |
| `terrain` | off | Sculpted ground: see [terrain](#terrain). |

### terrain

| Field | Default | |
|---|---|---|
| `on` | `false` | |
| `size` | `2000` | Side of the square, in metres. |
| `res` | `128` | Cells across (2-512). One cell is `size / res` metres. |
| `cx` / `cz` | `0`, `0` | Its centre. |
| `heights` | `""` | `(res+1)²` corner heights, row by row from -Z to +Z, each row -X to +X: base64 of little-endian Int16, in decimetres above `ground.y`. Empty or the wrong length: flat. |
| `paint` | `""` | `res²` cells, same order: base64 bytes, each an index into `surfaces`. Empty: all `surfaces[0]`. |
| `surfaces` | `["grass","dirt","hardpack","snow","asphalt","ice"]` | The surfaces the paint indexes. |

Each cell is two triangles split from corner (i, j) to (i+1, j+1). The flat ground, if on, sits 0.3 m lower so the two never
flicker. Every painted surface becomes its own mesh with that surface's handling.

## track

| Field | Default | |
|---|---|---|
| `closed` | `true` | Races are laps: leave it closed. |
| `nodes` | | At least 3. Each: `p` `[x,y,z]`, `w` half width (`12`), `bank` degrees (`0`; + drops the right edge), `l` / `r` the edge on each side from this node to the next (`"kerb"`), `surface` the road from this node to the next (`"asphalt"`, see [surfaces](#surfaces)), `landing` `true` if the road from this node to the next is a landing slope (editor only: the checker doesn't call it too steep; MapKit ignores it). |
| `start` | `0` | The start line, along the road. The grid is behind it, the player at the back. |
| `thickness` | `0.8` | Of the road slab. |
| `centerLine` | `true` | Dashed line. |
| `supports` | `true` | Pillars wherever the road is over 2 m above the ground. |
| `colors` | | `road`, `line`, `kerbA`, `kerbB`, `barrier`, `wall`, `support` |
| `grid` | | The starting grid: see [grid](#grid). |

Edges: `none`, `kerb` (2.4 m, flat, red/white), `barrier` (1.6 m high), `wall` (4.5 m), `kerb+barrier`, `kerb+wall`. Barriers and
walls count as walls to the game.

### The curve

The road runs through the nodes as a centripetal (alpha 0.5) Catmull-Rom spline. Each span between two nodes is cut into
`max(2, ceil(span length / 2))` samples; width and banking are eased between the two nodes with smoothstep. For an open track the
ends are extended by mirroring. `MapKit/src/Curve.cs` and `editor/js/curve.js` are the same code.

### grid

| Field | Default | |
|---|---|---|
| `bots` | `5` | 0-11. The game's own maps race 5. |
| `layout` | `"staggered"` | Laid out behind the start line: `staggered` (two lanes), `single` (single file), `rows` (side by side). |
| `across` | `3` | Cars per row, for `rows` (2-4). |
| `behind` / `gap` | `10`, `12` | Start line to the front slot; between one slot (or row) and the next. |
| `playerAt` | `"back"` | `back` or `front`. |
| `lift` | `1.5` | Cars appear this many metres above their slot and drop onto it. |
| `custom` | `false` | `true`: `slots` instead of the layout. |
| `slots` | `[]` | `{ "p": [x,y,z], "yaw": degrees (0 = +Z), "player": false }`, front first; `p` is on the surface. One `player` (else the last). The bots are the rest, so `bots` is ignored. |

The game reads its grid before MapKit builds the map and spawns bots at a fixed height, so MapKit hands it the map's slots and then
puts each bot on its slot, `lift` above it.

## surfaces

What cars drive on. Every road section, the ground and each painted patch of terrain gets the game's own `HandlingModifier` with
these values (the presets are the game's own maps' values; ice is MapKit's):

| Name | grip | resistance | suspension | offroad |
|---|---|---|---|---|
| `asphalt` | 1 | 1 | 0.1 | no |
| `dirt` | 0.7 | 2 | 0.1 | yes |
| `grass` | 0.8 | 1.1 | -0.02 | yes |
| `snow` | 0.7 | 1 | -0.12 | yes |
| `hardpack` | 0.9 | 0.3 | -0.1 | yes |
| `ice` | 0.45 | 0.9 | -0.1 | no |

`grip` scales cornering and braking grip, `resistance` rolling drag, `suspension` the ride height, and `offroad` plays the off-road
tyre sounds. The top-level `"surfaces"` object changes any of them for the map, and may add new names:
`"surfaces": { "ice": { "grip": 0.3 }, "mud": { "grip": 0.6, "resistance": 3, "offroad": true, "color": "#4a3a2a" } }`.
Anything not given is asphalt's (or the preset's). The bots plan with a section's grip (at most 1), so they brake earlier on it.
Road sections that are not asphalt take the surface's colour and have no centre line.

## ai

| Field | Default | |
|---|---|---|
| `margin` | `3` | Metres the bots keep off each edge of the road. |
| `spacing` | `16` | Metres between the bots' waypoints. They aim about 1.5 waypoints ahead: shorter follows tight bends, longer cuts corners. |
| `heightWeight` | `3` | Heights count this many times over when the game works out where a car is. Raise it for roads stacked over each other. |
| `custom` | absent | A hand-drawn path for the bots instead of the road: nodes `{ "p": [x,y,z], "w": room either side }`, always a loop. |
| `zones` | `[]` | `{ "from": s, "to": s, "grip": 1, "jump": false }`. `grip` < 1: the bots plan with less grip there (brake earlier). `jump`: they don't slow for the crest, random drops never land there, stuck bots are not put back inside it. A zone may wrap past the start. |

## objects

Every object: `type`, `name` (`""`), `p` (the middle of its base), `rot` (Euler degrees, Unity order), `s` (size), `color`.
Solid shapes also take `solid` (`true`), `wall` (`false`: counts as a track wall), `unlit` (`false`: glows).

| `type` | Uses | |
|---|---|---|
| `box` | `s` | |
| `ramp` | `s` | Rises along its +Z to height `s.y`. |
| `cylinder` | `s` | Pillar: `s.x`/`s.z` diameters, `s.y` height. |
| `cone` | `s` | Traffic cone. |
| `tyres` | `s` | A stack, one tyre per 0.7 m of `s.y`. |
| `tree` | `s` | Trunk and a cone of leaves (`color`). |
| `rock` | `s`, `seed` | A lumpy boulder. |
| `sign` | `s`, `text`, `textColor` | A board with text on its +Z face. |
| `light` | `color`, `range`, `intensity` | A point light. |
| `barrel` | | The game's explosive barrel. |
| `wreck` | `seed`, `rot` | A burnt-out car from the game's AI car models. |
| `reset` | `s.x`, `s.z`, `rot.y`, `to` | A box: a car that resets inside it goes back to the road at `to`. |

An object with a `name` becomes its own game object of that name (under the map's root), so a script can find it; the rest are
batched by colour.
