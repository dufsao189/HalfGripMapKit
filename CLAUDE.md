# CLAUDE.md

Half Grip MapKit: a browser map editor (`editor/`) and the HalfGripTools source mod that plays its maps (`MapKit/`, id `mapkit`).
Each exported map is a mod folder of its own (`mod.json` requiring `mapkit`, `map.json`, icons, optional `src/*.cs` and audio).

- Compile check: `dotnet build tools/Check.csproj` (game DLLs from the Steam path; `-p:GameDir=...` elsewhere).
- Editor: `python3 -m http.server 8765 --directory editor` (ES modules + import map; does not run from file://). three.js r170 and
  JSZip are vendored in `editor/vendor`; Monaco loads from jsDelivr in the Code tab, with a textarea fallback.
- Examples: `python3 tools/make_examples.py` writes only the canyon example (`editor/examples/canyon.json` and installable
  `examples/CanyonRun/`). `editor/examples/figure-eight.json` and `jump-park.json` are the user's published maps (repos
  HalfGripFigureEight, HalfGripJumpPark), copied in by hand with `icon` blanked, not generated. The
  editor opens Figure Eight on a first visit (no autosave yet), renamed "My Figure Eight": the user's wish. Loading an example
  blanks its author, so exports don't carry it. The canyon example comes with a script (`SCRIPTED_EXAMPLES` in app.js: the
  template, which spins objects named "Spinner…" at `custom.spinSpeed`); `examples/CanyonRun/src/Custom.cs` is that template, kept in git.
- `MapKit/src/Curve.cs` and `editor/js/curve.js` must stay the same sums (distances along the road are shared). Likewise the
  geometry in `TrackMesh.cs`/`Props.cs` and `editor/js/preview.js`, and the defaults in `MapData.cs` and `editor/js/model.js`.
  docs/FORMAT.md lists every field.
- Surfaces: the preset table is in both `MapKit/src/Surfaces.cs` and `editor/js/model.js` (`SURFACES`); values are the game's own
  maps' `HandlingModifier`s (read from its scenes), ice is ours. Each surface's colliders get a `HandlingModifier`.
- Terrain: `heights` base64 Int16 LE decimetres, `(res+1)^2`; `paint` base64 bytes `res^2`. Read in `MapData.ReadTerrain`, built by
  `TerrainMesh.cs`; editor side `editor/js/terrain.js` (`Field`). Cell diagonal (i,j)-(i+1,j+1) in both.
- Coordinates in map.json are Unity's. The editor mirrors z for three.js (`toThree`/`fromThree`); Euler (x,y,z) degrees ->
  three.js `(-x, -y, z)` order `YXZ`.
- HalfGripTools compiles each mod only against the game, BepInEx, Harmony and itself, never other mods: map code cannot reference
  MapKit. `Hooks.cs` finds `MapScript` in assembly `HalfGripMod.<id>` and calls `OnBuild/OnRaceStart/OnLap/OnFinish/OnUnload`.
- Runtime is the Ghost Garage approach (StadiumAsh copy, `MenuManager.TrackIndex` patched to the host's scene, ENVIROMENT's
  Ground/GroundTerrain/Track*/Decoration hidden, lap line every 20 m x10 samples, bot path every `ai.spacing` x2, waypoint localScale
  = (room, grip, room), `PathJump` in jump zones). `GetClosestPointIndex` is a lowest-priority postfix: Highway's prefix clobbers it.
- The test run in the editor must stay clearly not the game: a plain marker block, third person, editor HUD (user's wish).
- Grid: `GridData.Resolve` (C#) = `resolveGrid` (editor/js/grid.js). The game reads its bot slots in `TrackManager.Awake` (before our
  sceneLoaded) and spawns bots at y = 1 unless TrackVariants is active: `PlaceGrid` sets the private `startPositions` list to our
  slots (cloning host slots past the host's count), and a `SpawnEnemies` postfix (`PlaceBots`) puts each bot on the nearest slot.
- Track indices: `MapData.StableIndex(id)` = 1000 + FNV-1a % 8000, bumped on collision. Other map mods use 20-25, 30, 41.
