using System;
using System.Collections.Generic;
using System.Linq;
using HarmonyLib;
using TMPro;
using UnityEngine;
using UnityEngine.SceneManagement;

namespace HalfGripMapKit
{
	/// <summary>
	/// Turns the host map's scene into a MapKit map when one of its races loads. Runs on <c>sceneLoaded</c>, after every Awake and before
	/// any Start, so the lap counter, the grid, the hazards and the reset logic all find the new track.
	/// </summary>
	internal static class MapScene
	{
		private static Catalog.Entry active;
		private static Curve road;
		private static Curve botCurve;
		private static PathManager path;
		private static KDTree weighted;
		private static PathManager bots;
		private static KDTree weightedBots;
		private static GameObject root;
		private static readonly List<GameObject> hidden = new List<GameObject>();
		private static Collider rainPlane;
		private static TMP_FontAsset font;
		private static Quaternion heading = Quaternion.identity;

		/// <summary>A MapKit race is loaded and its track line is in place.</summary>
		internal static bool Loaded => path != null && active != null;

		internal static Catalog.Entry Active => Loaded ? active : null;

		internal static Quaternion GridHeading => heading;

		internal static Curve Road => road;

		/// <summary>The lowest anything of the map goes: below this a car has fallen off the world.</summary>
		internal static float Floor { get; private set; }

		internal static float HeightWeight => active != null ? active.Data.Ai.HeightWeight : 1f;

		/// <summary>Where along the road p is nearest to.</summary>
		internal static float RoadS(Vector3 p)
		{
			return road == null ? 0f : road.Project(p, HeightWeight);
		}

		/// <summary>In a jump zone (or on the grid): nothing is dropped there.</summary>
		internal static bool NoDrops(Vector3 p)
		{
			if (!Loaded)
			{
				return false;
			}
			float s = RoadS(p);
			float start = active.Data.Track.Start;
			if (road.Closed && Mathf.Repeat(start - s, road.Length) < 90f)
			{
				return true;
			}
			foreach (KeyValuePair<Vector3, Quaternion> sl in gridSlots)
			{
				if ((sl.Key - p).sqrMagnitude < 14f * 14f)
				{
					return true;
				}
			}
			return InJump(s);
		}

		internal static bool InJump(float s)
		{
			if (active == null || road == null)
			{
				return false;
			}
			foreach (MapData.Zone z in active.Data.Ai.Zones)
			{
				if (z.Jump && Within(s, z.From, z.To))
				{
					return true;
				}
			}
			return false;
		}

		/// <summary>The grip the bots plan with at s: the road section's surface, less any slow zone.</summary>
		private static float GripAt(float s)
		{
			int i = road.Locate(s, out _);
			float grip = Mathf.Min(1f, active.Data.SurfaceOf(active.Data.Track.Nodes[road.Seg[i]].Surface).Grip);
			foreach (MapData.Zone z in active.Data.Ai.Zones)
			{
				if (Within(s, z.From, z.To))
				{
					grip = Mathf.Min(grip, z.Grip);
				}
			}
			return grip;
		}

		/// <summary>s between from and to along the road, round the start of a loop if the zone crosses it.</summary>
		private static bool Within(float s, float from, float to)
		{
			if (road.Closed)
			{
				float span = Mathf.Repeat(to - from, road.Length);
				return Mathf.Repeat(s - from, road.Length) <= span;
			}
			return s >= Mathf.Min(from, to) && s <= Mathf.Max(from, to);
		}

		internal static bool TryClosest(PathManager from, Vector3 position, out int index)
		{
			index = 0;
			KDTree tree = from == null || !Loaded ? null : from == path ? weighted : from == bots ? weightedBots : null;
			if (tree == null)
			{
				return false;
			}
			index = tree.FindClosestPointIndex(new Vector3(position.x, position.y * HeightWeight, position.z));
			return index >= 0;
		}

		internal static void OnSceneLoaded(Scene scene)
		{
			Clear();
			Catalog.Entry entry = Catalog.Find(RunState.ActiveMap);
			if (entry == null)
			{
				return;
			}
			TrackManager tm = UnityEngine.Object.FindFirstObjectByType<TrackManager>();
			if (tm == null || tm.playerCarController == null || tm.lapManager == null || tm.lapManager.trackLine == null)
			{
				return;
			}
			try
			{
				active = entry;
				Build(scene, tm, entry);
			}
			catch (Exception e)
			{
				Mod.Log.LogError(entry.Data.DisplayName + " could not be built: " + e);
				path = null;
			}
		}

		private static void Clear()
		{
			if (active != null)
			{
				Hooks.Call(active, "OnUnload");
			}
			active = null;
			road = null;
			botCurve = null;
			path = null;
			weighted = null;
			bots = null;
			weightedBots = null;
			root = null;
			hidden.Clear();
			rainPlane = null;
		}

		internal static void Unload()
		{
			if (root != null)
			{
				UnityEngine.Object.Destroy(root);
			}
			foreach (GameObject go in hidden)
			{
				if (go != null)
				{
					go.SetActive(true);
				}
			}
			if (rainPlane != null)
			{
				rainPlane.enabled = true;
			}
			Clear();
		}

		private static void Build(Scene scene, TrackManager tm, Catalog.Entry entry)
		{
			MapData map = entry.Data;
			GameObject env = scene.GetRootGameObjects().FirstOrDefault(g => g.name == "ENVIROMENT");
			int layer = 0;
			Material source = null;
			float hostGround = 0f;
			if (env != null)
			{
				Transform groundT = env.transform.Find("Ground");
				if (groundT != null)
				{
					layer = groundT.gameObject.layer;
					hostGround = groundT.position.y;
					if (groundT.TryGetComponent(out MeshRenderer gr))
					{
						source = gr.sharedMaterial;
					}
				}
				// The host's own track and scenery go; its weather, lights, volume and start lights stay.
				foreach (Transform child in env.transform.Cast<Transform>().ToList())
				{
					string n = child.name;
					if (n == "Ground" || n == "GroundTerrain" || n.StartsWith("Track") || n == "Decoration")
					{
						if (child.gameObject.activeSelf)
						{
							child.gameObject.SetActive(false);
							hidden.Add(child.gameObject);
						}
					}
				}
				Transform rain = env.transform.Find("Weather/ParticleColliderPlane");
				if (rain != null && rain.TryGetComponent(out rainPlane))
				{
					rainPlane.enabled = false;
				}
			}
			else
			{
				Mod.Log.LogWarning(map.DisplayName + ": the host scene has no ENVIROMENT object; its scenery stays");
			}

			road = Curve.Build(map.Track.Nodes, map.Track.Closed);
			if (!map.Track.Closed)
			{
				Mod.Log.LogWarning(map.DisplayName + ": the track is not a closed loop. The lap line still runs from its end straight back to its start.");
			}
			botCurve = map.Ai.Custom != null ? Curve.Build(map.Ai.Custom, true) : road;
			float lowest = map.Env.GroundY;
			if (map.Terrain.On && map.Terrain.Heights != null)
			{
				lowest = Mathf.Min(lowest, map.Env.GroundY + map.Terrain.Heights.Min());
			}
			Floor = Mathf.Min(lowest, road.P.Min(p => p.y)) - 30f;

			Kit kit = new Kit();
			TrackMesh.Build(kit, map, road);
			TerrainMesh.Build(kit, map);
			List<ResetSpot> resets = new List<ResetSpot>();
			Props.Build(kit, map, resets);

			root = new GameObject("MapKit " + map.Id);
			Dictionary<(Color, bool), Material> materials = new Dictionary<(Color, bool), Material>();
			Material Mat(Color c, bool unlit)
			{
				if (!materials.TryGetValue((c, unlit), out Material m))
				{
					m = unlit ? MakeUnlit(source, c) : MakeMaterial(source, c);
					materials[(c, unlit)] = m;
				}
				return m;
			}

			int meshes = 0, triangles = 0;
			foreach (Batch batch in kit.Batches.Values)
			{
				if (batch.Count == 0)
				{
					continue;
				}
				GameObject go = new GameObject(batch.Name) { layer = layer };
				go.transform.SetParent(root.transform, false);
				Mesh mesh = batch.ToMesh();
				go.AddComponent<MeshFilter>().sharedMesh = mesh;
				MeshRenderer renderer = go.AddComponent<MeshRenderer>();
				renderer.sharedMaterial = Mat(batch.Color, batch.Unlit);
				if (batch.Unlit)
				{
					renderer.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
				}
				if (batch.Collide)
				{
					go.AddComponent<MeshCollider>().sharedMesh = mesh;
					batch.Surface?.Apply(go);
				}
				if (batch.Wall)
				{
					try
					{
						go.tag = "Wall";
					}
					catch (Exception)
					{
					}
				}
				meshes++;
				triangles += mesh.triangles.Length / 3;
			}

			Labels(kit.Labels);
			Lights(kit.Lights);
			Barrels(kit.Barrels);
			int wrecks = kit.Wrecks.Count > 0 ? Wrecks.Build(tm, kit.Wrecks, root.transform, layer, c => Mat(c, false)) : 0;
			Mod.Log.LogInfo(map.DisplayName + " built: lap " + road.Length.ToString("0") + " m, " + meshes + " meshes, " + triangles + " triangles, " + kit.Labels.Count + " signs, " + kit.Lights.Count + " lights, " + kit.Barrels.Count + " barrels, " + wrecks + " wrecks, " + resets.Count + " reset zones");

			Rewire(tm, map);
			PlaceGrid(tm, env, map, hostGround);
			SpreadHazards(map);
			ResetZones(resets);

			root.AddComponent<BotWatch>().Track = tm;
			RaceWatch watch = root.AddComponent<RaceWatch>();
			watch.Track = tm;
			watch.Entry = entry;

			Hooks.Call(entry, "OnBuild", root, Context(tm, map));
		}

		/// <summary>What a map's script gets besides its root: see docs/SCRIPTING.md.</summary>
		private static Dictionary<string, object> Context(TrackManager tm, MapData map)
		{
			Curve r = road;
			return new Dictionary<string, object>
			{
				["id"] = map.Id,
				["name"] = map.DisplayName,
				["folder"] = map.Folder,
				["custom"] = map.Custom,
				["trackManager"] = tm,
				["length"] = r.Length,
				["start"] = map.Track.Start,
				["pointAt"] = (Func<float, Vector3>)r.PointAt,
				["rightAt"] = (Func<float, Vector3>)r.RightAt,
				["forwardAt"] = (Func<float, Vector3>)r.ForwardAt,
				["widthAt"] = (Func<float, float>)r.WidthAt,
				["roadS"] = (Func<Vector3, float>)RoadS,
				["log"] = (Action<string>)(s => Mod.Log.LogInfo("[" + map.Id + "] " + s)),
			};
		}

		// ---- materials -----------------------------------------------------------------------------------------

		/// <summary>The host ground's shader (so lighting and shadows match the game), in a flat colour.</summary>
		private static Material MakeMaterial(Material source, Color color)
		{
			Shader shader = source != null ? source.shader : null;
			Material m = shader != null ? new Material(shader) : null;
			if (m == null || (!m.HasProperty("_BaseColor") && !m.HasProperty("_Color")))
			{
				m = new Material(Shader.Find("Universal Render Pipeline/Lit") ?? Shader.Find("Sprites/Default"));
			}
			Paint(m, color);
			if (m.HasProperty("_Smoothness"))
			{
				m.SetFloat("_Smoothness", 0.05f);
			}
			if (m.HasProperty("_Metallic"))
			{
				m.SetFloat("_Metallic", 0f);
			}
			m.hideFlags = HideFlags.HideAndDontSave;
			return m;
		}

		private static Material MakeUnlit(Material source, Color color)
		{
			Shader shader = Shader.Find("Universal Render Pipeline/Unlit");
			if (shader == null)
			{
				return MakeMaterial(source, color);
			}
			Material m = new Material(shader) { hideFlags = HideFlags.HideAndDontSave };
			Paint(m, color);
			return m;
		}

		private static void Paint(Material m, Color color)
		{
			if (m.HasProperty("_BaseColor"))
			{
				m.SetColor("_BaseColor", color);
			}
			if (m.HasProperty("_Color"))
			{
				m.SetColor("_Color", color);
			}
		}

		// ---- signs, lights, barrels ----------------------------------------------------------------------------

		private static void Labels(List<Label> labels)
		{
			if (labels.Count == 0)
			{
				return;
			}
			font = Resources.FindObjectsOfTypeAll<TMP_FontAsset>().FirstOrDefault(f => f.name.Contains("m6x11")) ?? Resources.FindObjectsOfTypeAll<TMP_FontAsset>().FirstOrDefault();
			if (font == null)
			{
				Mod.Log.LogWarning("No TextMeshPro font found, the signs stay blank.");
				return;
			}
			foreach (Label l in labels)
			{
				GameObject go = new GameObject("Sign text");
				go.transform.SetParent(root.transform, false);
				// Text reads from its -Z side, so it looks away from whoever should read it.
				go.transform.SetPositionAndRotation(l.Pos, Quaternion.LookRotation(-l.Facing, Vector3.up));
				TextMeshPro text = go.AddComponent<TextMeshPro>();
				text.font = font;
				text.text = l.Text;
				text.color = l.Color;
				text.alignment = TextAlignmentOptions.Center;
				text.rectTransform.sizeDelta = l.Size;
				text.enableAutoSizing = true;
				text.fontSizeMin = 1f;
				text.fontSizeMax = 400f;
				text.overflowMode = TextOverflowModes.Overflow;
			}
		}

		private static void Lights(List<LightSpot> spots)
		{
			foreach (LightSpot s in spots)
			{
				GameObject go = new GameObject("Light");
				go.transform.SetParent(root.transform, false);
				go.transform.position = s.Pos;
				Light l = go.AddComponent<Light>();
				l.type = LightType.Point;
				l.color = s.Color;
				l.range = s.Range;
				l.intensity = s.Intensity;
				l.shadows = LightShadows.None;
			}
		}

		/// <summary>The game's own explosive barrels (from its random drops).</summary>
		private static void Barrels(List<Vector3> spots)
		{
			if (spots.Count == 0)
			{
				return;
			}
			RandomDropsProfile.Entry entry = null;
			try
			{
				entry = RandomDropsProfile.Default?.entries?.FirstOrDefault(e => e != null && e.prefab != null && e.prefab.GetComponentInChildren<ExplosiveBarrel>(true) != null);
			}
			catch (Exception e)
			{
				Mod.Log.LogWarning("Looking for the explosive barrel failed: " + e.Message);
			}
			if (entry == null)
			{
				Mod.Log.LogWarning("No explosive barrel among the game's random drops: those spots stay empty.");
				return;
			}
			System.Random rng = new System.Random(41);
			foreach (Vector3 at in spots)
			{
				GameObject barrel = UnityEngine.Object.Instantiate(entry.prefab, at + Vector3.up * entry.heightOffset, Quaternion.Euler(0f, (float)rng.NextDouble() * 360f, 0f), root.transform);
				// A dropped barrel clears itself away after 20 s; these stay until they are hit.
				foreach (ExplosiveBarrel b in barrel.GetComponentsInChildren<ExplosiveBarrel>(true))
				{
					b.destroyTime = 1e7f;
				}
			}
		}

		// ---- the race ------------------------------------------------------------------------------------------

		/// <summary>
		/// Replaces the host's track line with the map's road (lap counter, resets, drops: waypoints every 20 m, 10 samples each) and
		/// rebuilds the bots' own path the way the game's maps have one: waypoints every <c>ai.spacing</c> m with 2 samples between, so a bot,
		/// which steers at the point three samples ahead, looks about 1.5 waypoints down the road.
		/// </summary>
		private static void Rewire(TrackManager tm, MapData map)
		{
			LapManager lap = tm.lapManager;
			PathManager line = lap.trackLine;
			PathManager botLine = lap.enemyTrackLines?.FirstOrDefault(p => p != null && p != line);
			float start = map.Track.Start;

			Fill(line, road, start, 20f, 0f, 10, false);
			weighted = Weigh(line, map.Ai.HeightWeight);
			path = line;

			if (botLine != null)
			{
				bool custom = botCurve != road;
				float botStart = custom ? botCurve.Project(road.PointAt(start), map.Ai.HeightWeight) : start;
				Fill(botLine, botCurve, botStart, map.Ai.Spacing, custom ? 0f : map.Ai.Margin, 2, true);
				weightedBots = Weigh(botLine, map.Ai.HeightWeight);
				bots = botLine;
			}
			else
			{
				Mod.Log.LogWarning("The scene has no enemy track line: the bots drive the lap line.");
				botLine = line;
			}
			foreach (PathManager shown in new[] { line, botLine })
			{
				if (Mod.ShowPath.Value && shown.TryGetComponent(out LineRenderer renderer))
				{
					renderer.enabled = true;
				}
			}

			lap.enemyTrackLines = new List<PathManager> { botLine };
			foreach (PathManager other in UnityEngine.Object.FindObjectsByType<PathManager>(FindObjectsSortMode.None))
			{
				if (other != line && other != botLine)
				{
					other.gameObject.SetActive(false);
					hidden.Add(other.gameObject);
				}
			}

			tm.allowFigureEightTracks = true;
			// A reset looks down from just above the line, so a road under a bridge is not reset onto the bridge.
			tm.resetRayHeight = 4f;
			tm.resetRayLength = 30f;

			TrackScatter scatter = UnityEngine.Object.FindFirstObjectByType<TrackScatter>();
			if (scatter != null)
			{
				scatter.path = line;
			}
			Mod.Log.LogInfo("Track line: " + line.controlPoints.Length + " waypoints, " + line.sampledPoints.Count + " samples, " + line.trackLength.ToString("0") + " m");
			if (botLine != line)
			{
				Mod.Log.LogInfo("Bot path (" + (botCurve != road ? "hand-drawn" : "the road, " + map.Ai.Margin.ToString("0.#") + " m off the edges") + "): " + botLine.controlPoints.Length + " waypoints, " + botLine.sampledPoints.Count + " samples, " + botLine.trackLength.ToString("0") + " m");
			}
		}

		/// <summary>Distances from the start along the curve to put waypoints at: every <paramref name="step"/> m, and at every 1.5 m of climb.</summary>
		private static List<float> Stops(Curve c, float start, float step)
		{
			float length = c.Closed ? c.Length : c.Cum[c.Cum.Length - 1];
			List<float> stops = new List<float> { 0f };
			float lastY = c.PointAt(start).y;
			float since = 0f;
			for (float rel = 1f; rel < length; rel += 1f)
			{
				since += 1f;
				float y = c.PointAt(start + rel).y;
				if (since >= step || Mathf.Abs(y - lastY) > 1.5f)
				{
					stops.Add(rel);
					since = 0f;
					lastY = y;
				}
			}
			// Never a waypoint right on top of the first: a near-zero step reads to the AI as a hairpin, and it brakes at the line.
			while (stops.Count > 4 && length - stops[stops.Count - 1] < step * 0.4f)
			{
				stops.RemoveAt(stops.Count - 1);
			}
			return stops;
		}

		/// <summary>Puts a curve on a track line: waypoints, room either side (less <paramref name="keep"/>), grip and jump marks, and bakes it.</summary>
		private static void Fill(PathManager line, Curve c, float start, float step, float keep, int samples, bool forBots)
		{
			foreach (Transform child in line.transform.Cast<Transform>().ToList())
			{
				child.SetParent(null);
				UnityEngine.Object.Destroy(child.gameObject);
			}
			bool custom = c != road;
			int jumps = 0, eased = 0;
			List<float> stops = Stops(c, start, step);
			for (int i = 0; i < stops.Count; i++)
			{
				float s = start + stops[i];
				Vector3 at = c.PointAt(s);
				float roadS = custom ? RoadS(at) : c.Norm(s);
				float room = Mathf.Max(1.5f, c.WidthAt(s) - keep);
				GameObject point = new GameObject("MK" + (i + 1));
				point.transform.SetParent(line.transform, true);
				point.transform.position = at;
				// x: the room to the right of the point, z: to its left; y is the grip, which only the bots' speed planner reads.
				float grip = forBots ? GripAt(roadS) : 1f;
				if (grip < 1f)
				{
					eased++;
				}
				point.transform.localScale = new Vector3(room, grip, room);
				point.AddComponent<PathControlPointEditorController>();
				if (InJump(roadS))
				{
					point.AddComponent<PathJump>().reach = 1;
					jumps++;
				}
			}
			line.gameObject.SetActive(true);
			line.enabled = true;
			Traverse.Create(line).Field("samplesPerSegment").SetValue(samples);
			AccessTools.Method(typeof(PathManager), "InitializePath").Invoke(line, null);
			Traverse.Create(line).Field("snapLanesToGround").SetValue(false);
			// Random drops look for the ground from this high above the line; the host's 200 would land them on a bridge overhead.
			Traverse.Create(line).Field("snapRayHeight").SetValue(4f);
			line.BakeRacingLine();
			if (jumps > 0 || eased > 0)
			{
				Mod.Log.LogInfo(line.name + ": " + jumps + " waypoints marked as jumps, " + eased + " with less grip");
			}
		}

		private static KDTree Weigh(PathManager line, float heightWeight)
		{
			return new KDTree(line.sampledPoints.ConvertAll(p => new Vector3(p.x, p.y * heightWeight, p.z)));
		}

		/// <summary>A bot that respawns looks for the ground from just above its path, not from 200 m up (a bridge).</summary>
		/// <summary>After the game spawns the bots (all at y = 1, facing the grid's heading): each onto the slot it was spawned over.</summary>
		internal static void PlaceBots(TrackManager tm)
		{
			if (!Loaded || gridSlots.Count == 0)
			{
				return;
			}
			float lift = active.Data.Track.Grid.Lift;
			foreach (EnemyController bot in tm.Enemies)
			{
				if (bot == null)
				{
					continue;
				}
				Vector3 at = bot.transform.position;
				KeyValuePair<Vector3, Quaternion> best = gridSlots[0];
				float bestD = float.MaxValue;
				foreach (KeyValuePair<Vector3, Quaternion> sl in gridSlots)
				{
					float d = (sl.Key.x - at.x) * (sl.Key.x - at.x) + (sl.Key.z - at.z) * (sl.Key.z - at.z);
					if (d < bestD)
					{
						bestD = d;
						best = sl;
					}
				}
				Vector3 pos = best.Key + Vector3.up * lift;
				bot.transform.SetPositionAndRotation(pos, best.Value);
				Rigidbody rb = bot.GetComponent<Rigidbody>();
				if (rb != null)
				{
					rb.position = pos;
					rb.rotation = best.Value;
					rb.linearVelocity = Vector3.zero;
					rb.angularVelocity = Vector3.zero;
				}
			}
			Physics.SyncTransforms();
			Mod.Log.LogInfo($"{tm.Enemies.Count} bots on the grid, dropped from {lift:0.#} m");
		}

		internal static void FixBot(EnemyController bot)
		{
			if (bot != null && Loaded)
			{
				Traverse.Create(bot).Field("resetRaycastHeight").SetValue(4f);
			}
		}

		/// <summary>The grid's slots in the world (surface point and heading), for the bot spawn fix and the no-drop check.</summary>
		private static readonly List<KeyValuePair<Vector3, Quaternion>> gridSlots = new List<KeyValuePair<Vector3, Quaternion>>();

		/// <summary>
		/// The grid: the map's slots (see <see cref="GridData"/>). The host's slot objects are moved there, cloned if the map has more
		/// bots than the host, and the rest turned off; the game read its list of bot slots in Awake, before the map was built, so it is
		/// handed the new list. The game drops bots at a fixed height (y = 1), so <see cref="PlaceBots"/> puts them on their slots.
		/// </summary>
		private static void PlaceGrid(TrackManager tm, GameObject env, MapData map, float hostGround)
		{
			float start = map.Track.Start;
			Vector3 f0 = road.ForwardAt(start);
			f0.y = 0f;
			heading = Quaternion.LookRotation(f0.sqrMagnitude > 1e-4f ? f0.normalized : Vector3.forward, Vector3.up);

			GridData grid = map.Track.Grid;
			List<GridData.Slot> slots = grid.Resolve(road, start, out int playerIndex);
			gridSlots.Clear();
			foreach (GridData.Slot sl in slots)
			{
				gridSlots.Add(new KeyValuePair<Vector3, Quaternion>(sl.P, Quaternion.Euler(0f, sl.Yaw, 0f)));
			}

			Transform container = tm.startingPositionsContainer.transform;
			Transform playerSlot = container.Cast<Transform>().FirstOrDefault(t => t.name == "PlayerPosition");
			CarControllerNew car = tm.playerCarController;
			float lift = playerSlot != null ? car.transform.position.y - playerSlot.position.y : 0.5f;

			List<Transform> hostSlots = container.Cast<Transform>().Where(t => t != playerSlot).ToList();
			List<Transform> botSlots = new List<Transform>();
			int used = 0;
			for (int i = 0; i < slots.Count; i++)
			{
				if (i == playerIndex)
				{
					continue;
				}
				Transform t;
				if (used < hostSlots.Count)
				{
					t = hostSlots[used];
				}
				else
				{
					t = UnityEngine.Object.Instantiate(hostSlots.Count > 0 ? hostSlots[0].gameObject : new GameObject("StartPosition"), container).transform;
					t.name = "StartPosition (MapKit " + used + ")";
				}
				used++;
				t.gameObject.SetActive(true);
				t.SetPositionAndRotation(slots[i].P, gridSlots[i].Value);
				botSlots.Add(t);
			}
			for (int i = used; i < hostSlots.Count; i++)
			{
				hostSlots[i].gameObject.SetActive(false);
			}
			Traverse.Create(tm).Field("startPositions").SetValue(botSlots);

			Vector3 playerAt = slots[playerIndex].P;
			Quaternion playerRot = gridSlots[playerIndex].Value;
			if (playerSlot != null)
			{
				playerSlot.SetPositionAndRotation(playerAt, playerRot);
			}
			lift = Mathf.Max(lift, grid.Lift);

			Transform ct = car.transform;
			AudioListener listener = car.GetComponentInChildren<AudioListener>(true);
			bool listenerOn = listener != null && listener.enabled;
			if (listenerOn)
			{
				listener.enabled = false;
			}
			Vector3 target = playerAt + Vector3.up * lift;
			ct.SetPositionAndRotation(target, playerRot);
			Rigidbody body = car.rb != null ? car.rb : car.GetComponent<Rigidbody>();
			if (body != null)
			{
				body.position = target;
				body.rotation = playerRot;
				body.linearVelocity = Vector3.zero;
				body.angularVelocity = Vector3.zero;
			}
			if (listenerOn)
			{
				listener.enabled = true;
			}
			Physics.SyncTransforms();

			Transform semaphore = env != null ? env.transform.Find("RaceStarterSemaphore") : null;
			if (semaphore != null)
			{
				float s = start - 6f;
				Vector3 at = road.PointAt(s) + road.RightAt(s) * (road.WidthAt(s) + 8f);
				semaphore.position = new Vector3(at.x, at.y + semaphore.position.y - hostGround, at.z);
				// The host's grid faces +X (yaw 90); turn the lights round with ours.
				semaphore.rotation = heading * Quaternion.Inverse(Quaternion.Euler(0f, 90f, 0f)) * semaphore.rotation;
			}
		}

		/// <summary>Chicken and trap spots round the road: not on the grid, not in jump zones.</summary>
		private static void SpreadHazards(MapData map)
		{
			HazardsSpawner_FINAL spawner = UnityEngine.Object.FindFirstObjectByType<HazardsSpawner_FINAL>();
			if (spawner == null)
			{
				return;
			}
			System.Random rng = new System.Random(map.Id.GetHashCode());
			List<GameObject> spots = new List<GameObject>();
			float length = road.Closed ? road.Length : road.Cum[road.Cum.Length - 1];
			int count = Mathf.Clamp(Mathf.RoundToInt(length / 30f), 8, 80);
			for (int i = 0; i < count; i++)
			{
				float s = map.Track.Start + 120f + (length - 200f) * i / (count - 1);
				if (InJump(road.Norm(s)))
				{
					continue;
				}
				float w = road.WidthAt(s) * 0.4f;
				GameObject spot = new GameObject("HazardSpot" + i);
				spot.transform.SetParent(root.transform, false);
				spot.transform.position = road.PointAt(s) + road.RightAt(s) * (float)(rng.NextDouble() * 2.0 * w - w);
				spots.Add(spot);
			}
			Traverse.Create(spawner).Field("spawnPositions").SetValue(spots);
		}

		/// <summary>A car that resets inside one of these goes back to the road at the zone's target.</summary>
		private static void ResetZones(List<ResetSpot> resets)
		{
			foreach (ResetSpot r in resets)
			{
				GameObject zone = new GameObject(r.Name);
				zone.transform.SetParent(root.transform, false);
				zone.transform.SetPositionAndRotation(r.Pos, Quaternion.Euler(0f, r.Yaw, 0f));
				GameObject to = new GameObject(r.Name + " target");
				to.transform.SetParent(zone.transform, false);
				to.transform.position = road.PointAt(r.To);
				ResetZone reset = zone.AddComponent<ResetZone>();
				reset.size = r.Size;
				reset.start = to.transform;
				reset.end = to.transform;
			}
		}
	}
}
