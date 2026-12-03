using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Reflection;
using BepInEx;
using UnityEngine;

namespace HalfGripMapKit
{
	/// <summary>
	/// Finds the maps: every folder in HalfGripMods with a mod.json and a map.json, switched on in the mod manager. Each becomes a
	/// MapDefinition in <c>RunConfig.maps</c> (a copy of its host map's, with a track index of its own), so it turns up on the run map and a
	/// saved run can find it again by name. This must happen before a saved run is restored, so it runs at load and at every scene.
	/// </summary>
	internal static class Catalog
	{
		internal sealed class Entry
		{
			public MapData Data;
			public MapDefinition Definition;
			public int HostTrack;
			public float LapLength;
			public Music Music;
		}

		internal static readonly List<Entry> Maps = new List<Entry>();
		private static bool scanned;

		/// <summary>Stadium's lap: the host's time objectives are scaled by the map's lap over this.</summary>
		private const float HostLap = 1457f;

		internal static Entry Find(MapDefinition def)
		{
			return def == null ? null : Maps.FirstOrDefault(e => e.Definition == def);
		}

		internal static Entry FindId(string id)
		{
			return Maps.FirstOrDefault(e => string.Equals(e.Data.Id, id, StringComparison.OrdinalIgnoreCase));
		}

		internal static void Scan()
		{
			if (scanned)
			{
				return;
			}
			scanned = true;
			string root = Path.Combine(Paths.BepInExRootPath, "HalfGripMods");
			if (!Directory.Exists(root))
			{
				return;
			}
			foreach (string folder in Directory.GetDirectories(root).OrderBy(f => f, StringComparer.OrdinalIgnoreCase))
			{
				string manifest = Path.Combine(folder, "mod.json");
				if (!File.Exists(Path.Combine(folder, "map.json")) || !File.Exists(manifest))
				{
					continue;
				}
				string id = "?";
				try
				{
					id = Json.Str(Json.Parse(File.ReadAllText(manifest)) as Dictionary<string, object>, "id", "");
					if (string.IsNullOrEmpty(id))
					{
						throw new FormatException("mod.json has no id");
					}
					if (!Enabled(id))
					{
						Mod.Log.LogInfo("Map " + id + " is switched off in the mod manager");
						continue;
					}
					MapData data = MapData.Load(id, folder);
					Entry e = new Entry { Data = data };
					if (!string.IsNullOrEmpty(data.Env.Music))
					{
						e.Music = new Music(data, Path.Combine(folder, data.Env.Music));
					}
					Maps.Add(e);
					Mod.Log.LogInfo("Map found: " + data.DisplayName + " (" + id + ", " + data.Track.Nodes.Count + " track nodes, " + data.Props.Count + " objects)");
				}
				catch (Exception ex)
				{
					Mod.Log.LogError("Map in " + Path.GetFileName(folder) + " (" + id + ") could not be read, left out: " + ex.Message);
				}
			}
			Mod.Log.LogInfo(Maps.Count + " MapKit map(s)");
		}

		/// <summary>HalfGripTools keeps which mods are switched off to itself; ask it by reflection, and assume on if that fails.</summary>
		private static bool Enabled(string id)
		{
			try
			{
				Type store = typeof(HalfGripTools.HalfGripMod).Assembly.GetType("HalfGripTools.ModStore");
				MethodInfo m = store?.GetMethod("IsEnabled", BindingFlags.Static | BindingFlags.NonPublic | BindingFlags.Public);
				if (m != null)
				{
					return (bool)m.Invoke(null, new object[] { id });
				}
			}
			catch (Exception)
			{
			}
			return true;
		}

		internal static void Ensure()
		{
			try
			{
				RunConfig config = RunConfig.Instance;
				if (config == null || config.maps == null)
				{
					return;
				}
				foreach (Entry e in Maps)
				{
					if (e.Definition == null)
					{
						Make(config, e);
					}
					if (e.Definition != null && !config.maps.Contains(e.Definition))
					{
						config.maps.Add(e.Definition);
					}
				}
			}
			catch (Exception ex)
			{
				Mod.Log.LogError("Could not add the MapKit maps: " + ex);
			}
		}

		internal static void Remove()
		{
			RunConfig config = RunConfig.Instance;
			if (config?.maps != null)
			{
				config.maps.RemoveAll(m => Maps.Any(e => e.Definition == m));
			}
		}

		private static void Make(RunConfig config, Entry e)
		{
			MapData d = e.Data;
			MapDefinition source = config.FindMap(d.Host) ?? config.FindMap("StadiumAsh") ?? config.maps.FirstOrDefault(m => m != null);
			if (source == null)
			{
				Mod.Log.LogWarning("The run config has no map to copy, " + d.DisplayName + " is not added.");
				return;
			}
			if (source.name != d.Host)
			{
				Mod.Log.LogWarning(d.DisplayName + ": no host map called '" + d.Host + "', built in " + source.name + " instead");
			}
			int index = d.TrackIndex > 0 ? d.TrackIndex : MapData.StableIndex(d.Id);
			while (config.maps.Any(m => m != null && m.trackIndex == index) || Maps.Any(o => o != e && o.Definition != null && o.Definition.trackIndex == index))
			{
				index++;
			}

			e.HostTrack = source.trackIndex;
			MapDefinition map = UnityEngine.Object.Instantiate(source);
			map.hideFlags = HideFlags.HideAndDontSave;
			map.name = d.MapName;
			map.displayName = d.DisplayName;
			map.conditions = string.Empty;
			map.trackIndex = index;
			map.allowMirror = false;
			map.allowReverse = false;
			map.allowMirrorReverse = false;
			map.mirrorIcon = null;
			map.reverseIcon = null;
			map.mirrorReverseIcon = null;

			e.LapLength = Curve.Build(d.Track.Nodes, true).Length;
			float scale = e.LapLength / HostLap * d.Benchmark;
			map.timeEarly = source.timeEarly * scale;
			map.timeMid = source.timeMid * scale;
			map.timeLate = source.timeLate * scale;

			if (source.weather != null)
			{
				MapData.EnvData env = d.Env;
				WeatherProfile w = UnityEngine.Object.Instantiate(source.weather);
				w.hideFlags = HideFlags.HideAndDontSave;
				w.rain = env.Weather == "rain";
				w.snow = env.Weather == "snow";
				w.ash = env.Weather == "ash";
				w.fogActive = env.Fog;
				w.fogColor = env.FogColor;
				w.fogStart = env.FogStart;
				w.fogEnd = env.FogEnd;
				w.headlightsActive = env.Headlights;
				w.gripMultiplier = env.Grip;
				if (!env.KeepHostLighting)
				{
					w.directionalLightColor = env.Sun;
					w.directionalLightIntensity = env.SunIntensity;
					w.ambientSkyColor = env.Ambient;
					w.ambientEquatorColor = Color.Lerp(env.Ambient, env.FogColor, 0.5f);
					w.ambientGroundColor = env.Ambient * 0.6f;
				}
				map.weather = w;
			}

			if (!string.IsNullOrEmpty(d.Icon))
			{
				Sprite icon = LoadSprite(Path.Combine(d.Folder, d.Icon), source.icon);
				if (icon != null)
				{
					map.icon = icon;
				}
			}
			e.Definition = map;
			Mod.Log.LogInfo(d.DisplayName + " added to the run config: track index " + index + ", host " + source.name + " (track " + e.HostTrack + "), lap " + e.LapLength.ToString("0") + " m, benchmark " + map.timeEarly.ToString("0") + "/" + map.timeMid.ToString("0") + "/" + map.timeLate.ToString("0") + " s");
		}

		/// <summary>A png from the map's folder as a sprite the size of the host's icon (pivot and pixels per unit copied).</summary>
		private static Sprite LoadSprite(string path, Sprite like)
		{
			try
			{
				if (!File.Exists(path))
				{
					return null;
				}
				Texture2D tex = new Texture2D(2, 2, TextureFormat.RGBA32, false) { hideFlags = HideFlags.HideAndDontSave, filterMode = FilterMode.Point };
				if (!ImageConversion.LoadImage(tex, File.ReadAllBytes(path)))
				{
					return null;
				}
				float ppu = like != null ? like.pixelsPerUnit * tex.width / Mathf.Max(1f, like.rect.width) : 100f;
				Sprite s = Sprite.Create(tex, new Rect(0, 0, tex.width, tex.height), new Vector2(0.5f, 0.5f), ppu);
				s.hideFlags = HideFlags.HideAndDontSave;
				return s;
			}
			catch (Exception ex)
			{
				Mod.Log.LogWarning("Icon " + path + " could not be loaded: " + ex.Message);
				return null;
			}
		}
	}
}
