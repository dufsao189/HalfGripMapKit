# Half Grip MapKit

Make your own race maps for **Half Grip**, no Unity needed.

- **The editor** runs in your browser: lay out a road in 3D, with hills, bridges, banking, kerbs, barriers and walls. Make it
  change surface as it goes (asphalt, dirt, grass, snow, hardpack, ice), and sculpt and paint terrain round it. Then place
  ramps, signs, trees, rocks, lights, the game's explosive barrels and wrecks. Check the AI's path and speeds, mark zones where the
  bots should brake or jump, and push a marker round to test the flow. Export gives you a mod to install.
- **MapKit** is a HalfGripTools mod. Install it once and it builds every MapKit map in the game. Maps turn up on the run map like the
  game's own tracks, with laps, grid, AI, hazards and random drops all working.
- **Scripting**: any map can carry its own C# (`src/Custom.cs`, written in the editor's Code tab). MapKit calls it when the map is
  built, at the start, on each lap and at the finish. See [docs/SCRIPTING.md](docs/SCRIPTING.md).

**Open the editor:** https://dufsao189.github.io/HalfGripMapKit/editor/

## Playing maps

You need [BepInEx and HalfGripTools](https://github.com/4l3x4nd3r0/HalfGripMods). Then, in the game's `BepInEx/HalfGripMods` folder:

1. `MapKit/` from this repo's latest release (once).
2. Each map's folder (unzip the map's .zip there). For a first one: [Figure Eight](https://github.com/dufsao189/HalfGripFigureEight).

Start a run: the maps are in the pool with the game's own. To go straight to one map, set
`TestMode = <the map's id>` in `BepInEx/config/halfgrip.mapkit.cfg` (empty again for normal runs).

## Making maps

Open the editor: it starts on [Figure Eight](https://github.com/dufsao189/HalfGripFigureEight), a map made with it, to change
or learn from. More in its *Examples* menu: [Jump Park](https://github.com/dufsao189/HalfGripJumpPark) and
[Canyon Run](https://github.com/dufsao189/HalfGripCanyonRun) (which has its own script), also made with it. The editor's
Help tab covers every tool. Your work is saved in the browser as you go; *Export mod* makes the .zip to share, and *Open* reads one
back.

To run the editor offline, serve the `editor` folder (browsers do not run it straight from disk):

```
python3 -m http.server 8000 --directory editor
```

then open http://localhost:8000.

## How it works

MapKit makes each map a copy of the Stadium map's definition with a track index of its own, loads Stadium's scene, hides
Stadium's track and scenery, and builds the map from `map.json`: road meshes and colliders, objects, the lap line, and the bots'
path (waypoints with room and grip, jump marks). It also patches a few game methods (track lookups weighted by height for bridges,
grid heading, drops kept out of jump zones). The format is in [docs/FORMAT.md](docs/FORMAT.md).

Maps are data, so if a game update changes how tracks work, MapKit gets updated and every map carries on working. Whether maps made
now will work in the full game depends on how much the full game changes. MapKit is built for the demo (game 0.419, HalfGripTools
1.0.6).

Built the same way as 4l3x4nd3r's Highway map. The bot path follows the approach of Oretsej's
[ProcTrack](https://github.com/htubdawg/ProcTrack).

## Licence

MIT. The editor includes three.js and JSZip (MIT, see `editor/vendor`).
Half Grip MapKit is a fan-made tool. It is not made or endorsed by the developers of Half Grip, and nothing from the game is
included: maps are built from the game's own assets at runtime.
