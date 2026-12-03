using System;
using System.Collections.Generic;
using System.IO;
using UnityEngine;

namespace HalfGripMapKit
{
	/// <summary>
	/// One map: its <c>map.json</c>, read into types. Every value has a default, so a map file only needs what it changes; the
	/// defaults here are the editor's (editor/js/model.js) and docs/FORMAT.md lists them all. Coordinates are the game's: metres, y up.
	/// </summary>
	public sealed class MapData
	{
		public const int Format = 1;

		public string Id;           // the map mod's id (mod.json)
		public string Folder;       // the map mod's folder
		public string Name;
		public string Author;
		public string Host = "StadiumAsh";   // the game map whose scene, sky and lighting the map is built in
		public int TrackIndex;      // 0: worked out from the id
		public float Benchmark = 1f;
		public string Icon = "";    // a png in the map's folder, for the run map

		public readonly EnvData Env = new EnvData();
		public readonly TrackData Track = new TrackData();
		public readonly AiData Ai = new AiData();
		public readonly List<Prop> Props = new List<Prop>();
		public Dictionary<string, object> Custom = new Dictionary<string, object>();

		public sealed class EnvData
		{
			public bool Ground = true;
			public float GroundSize = 3000f;
			public float GroundY = 0f;
			public Color GroundColor = Hex("#5c6645");
			public string Weather = "clear";   // clear, rain, snow, ash
			public bool Fog = true;
			public Color FogColor = Hex("#9ea8b3");
			public float FogStart = 80f;
			public float FogEnd = 1400f;
			public Color Sun = Hex("#fff5e0");
			public float SunIntensity = 1f;
			public Color Ambient = Hex("#8c949e");
			public bool KeepHostLighting = true;   // false: Sun/Ambient replace the host map's
			public bool Headlights;
			public float Grip = 1f;
			public string Music = "";              // an .ogg in the map's folder
		}

		public sealed class Node
		{
			public Vector3 P;
			public float W = 12f;       // half width of the road
			public float Bank;          // degrees, + drops the right edge
			public string L = "kerb";   // edge on the left of the road from this node to the next
			public string R = "kerb";
		}

		public sealed class TrackData
		{
			public bool Closed = true;
			public readonly List<Node> Nodes = new List<Node>();
			public float Thickness = 0.8f;
			public float Start;          // the start line, as a distance along the road from the first node
			public bool CenterLine = true;
			public bool Supports = true;
			public Color Road = Hex("#333338");
			public Color Line = Hex("#ebebdb");
			public Color KerbA = Hex("#cc1f1f");
			public Color KerbB = Hex("#f0f0f0");
			public Color Barrier = Hex("#c7c7c2");
			public Color Wall = Hex("#857f78");
			public Color Support = Hex("#8c8c87");
		}

		public sealed class Zone
		{
			public float From;
			public float To;
			public float Grip = 1f;     // < 1: the AI brakes earlier and corners slower here
			public bool Jump;           // the AI does not slow for crests here, and no random drops land here
		}

		public sealed class AiData
		{
			public float Margin = 3f;          // metres the AI keeps off each edge of the road
			public float Spacing = 16f;        // metres between the AI path's waypoints (it aims about 1.5 waypoints ahead)
			public float HeightWeight = 3f;    // heights count this many times over finding the nearest point of the path
			public List<Node> Custom;          // a hand-drawn AI path, or null to follow the road
			public readonly List<Zone> Zones = new List<Zone>();
		}

		public sealed class Prop
		{
			public string Type = "box";
			public string Name = "";
			public Vector3 P;
			public Vector3 Rot;
			public Vector3 S = Vector3.one;
			public Color Color = new Color(0.6f, 0.6f, 0.6f);
			public bool Solid = true;
			public bool Wall;
			public bool Unlit;
			public string Text = "";
			public float Range = 25f;
			public float Intensity = 2f;
			public float To;          // reset zones: where on the road a car that resets inside them is put
			public int Seed;
			public Dictionary<string, object> Raw;
		}

		public string DisplayName => string.IsNullOrEmpty(Name) ? Id : Name;

		/// <summary>The MapDefinition's name: saved runs find their maps by it.</summary>
		public string MapName => "MapKit_" + Id;

		// ---- reading -----------------------------------------------------------------------------------------------

		public static MapData Load(string id, string folder)
		{
			string path = Path.Combine(folder, "map.json");
			if (!(Json.Parse(File.ReadAllText(path)) is Dictionary<string, object> o))
			{
				throw new FormatException("map.json must be a JSON object");
			}
			int format = Json.Int(o, "format", Format);
			if (format > Format)
			{
				throw new FormatException("map.json is format " + format + ", this MapKit reads up to " + Format + ": update MapKit");
			}
			MapData m = new MapData { Id = id, Folder = folder };
			m.Name = Json.Str(o, "name", id);
			m.Author = Json.Str(o, "author", "");
			m.Host = Json.Str(o, "host", m.Host);
			m.TrackIndex = Json.Int(o, "trackIndex", 0);
			m.Benchmark = Mathf.Clamp(Json.Num(o, "benchmark", 1f), 0.2f, 5f);
			m.Icon = Json.Str(o, "icon", "");
			m.Custom = Json.Obj(o, "custom");

			Dictionary<string, object> env = Json.Obj(o, "environment");
			EnvData e = m.Env;
			Dictionary<string, object> ground = Json.Obj(env, "ground");
			e.Ground = Json.Bool(ground, "visible", e.Ground);
			e.GroundSize = Mathf.Clamp(Json.Num(ground, "size", e.GroundSize), 50f, 20000f);
			e.GroundY = Json.Num(ground, "y", e.GroundY);
			e.GroundColor = Json.Color(ground, "color", e.GroundColor);
			e.Weather = Json.Str(env, "weather", e.Weather).ToLowerInvariant();
			Dictionary<string, object> fog = Json.Obj(env, "fog");
			e.Fog = Json.Bool(fog, "on", e.Fog);
			e.FogColor = Json.Color(fog, "color", e.FogColor);
			e.FogStart = Json.Num(fog, "start", e.FogStart);
			e.FogEnd = Mathf.Max(e.FogStart + 1f, Json.Num(fog, "end", e.FogEnd));
			Dictionary<string, object> light = Json.Obj(env, "light");
			e.KeepHostLighting = Json.Bool(light, "keepHost", e.KeepHostLighting);
			e.Sun = Json.Color(light, "sun", e.Sun);
			e.SunIntensity = Json.Num(light, "sunIntensity", e.SunIntensity);
			e.Ambient = Json.Color(light, "ambient", e.Ambient);
			e.Headlights = Json.Bool(env, "headlights", e.Headlights);
			e.Grip = Mathf.Clamp(Json.Num(env, "grip", e.Grip), 0.2f, 2f);
			e.Music = Json.Str(env, "music", e.Music);

			Dictionary<string, object> track = Json.Obj(o, "track");
			TrackData t = m.Track;
			t.Closed = Json.Bool(track, "closed", t.Closed);
			t.Thickness = Mathf.Clamp(Json.Num(track, "thickness", t.Thickness), 0.1f, 20f);
			t.Start = Json.Num(track, "start", 0f);
			t.CenterLine = Json.Bool(track, "centerLine", t.CenterLine);
			t.Supports = Json.Bool(track, "supports", t.Supports);
			Dictionary<string, object> colors = Json.Obj(track, "colors");
			t.Road = Json.Color(colors, "road", t.Road);
			t.Line = Json.Color(colors, "line", t.Line);
			t.KerbA = Json.Color(colors, "kerbA", t.KerbA);
			t.KerbB = Json.Color(colors, "kerbB", t.KerbB);
			t.Barrier = Json.Color(colors, "barrier", t.Barrier);
			t.Wall = Json.Color(colors, "wall", t.Wall);
			t.Support = Json.Color(colors, "support", t.Support);
			foreach (object n in Json.List(track, "nodes"))
			{
				if (n is Dictionary<string, object> d)
				{
					t.Nodes.Add(ReadNode(d, new Node()));
				}
			}

			Dictionary<string, object> ai = Json.Obj(o, "ai");
			AiData a = m.Ai;
			a.Margin = Mathf.Clamp(Json.Num(ai, "margin", a.Margin), 0f, 20f);
			a.Spacing = Mathf.Clamp(Json.Num(ai, "spacing", a.Spacing), 6f, 40f);
			a.HeightWeight = Mathf.Clamp(Json.Num(ai, "heightWeight", a.HeightWeight), 1f, 20f);
			if (Json.Has(ai, "custom"))
			{
				a.Custom = new List<Node>();
				foreach (object n in Json.List(ai, "custom"))
				{
					if (n is Dictionary<string, object> d)
					{
						a.Custom.Add(ReadNode(d, new Node { W = 5f }));
					}
				}
				if (a.Custom.Count < 3)
				{
					a.Custom = null;
				}
			}
			foreach (object z in Json.List(ai, "zones"))
			{
				if (z is Dictionary<string, object> d)
				{
					a.Zones.Add(new Zone
					{
						From = Json.Num(d, "from", 0f),
						To = Json.Num(d, "to", 0f),
						Grip = Mathf.Clamp(Json.Num(d, "grip", 1f), 0.2f, 1.5f),
						Jump = Json.Bool(d, "jump", false),
					});
				}
			}

			foreach (object p in Json.List(o, "objects"))
			{
				if (p is Dictionary<string, object> d)
				{
					m.Props.Add(new Prop
					{
						Type = Json.Str(d, "type", "box").ToLowerInvariant(),
						Name = Json.Str(d, "name", ""),
						P = Json.Vec(d, "p", Vector3.zero),
						Rot = Json.Vec(d, "rot", Vector3.zero),
						S = Json.Vec(d, "s", Vector3.one),
						Color = Json.Color(d, "color", new Color(0.6f, 0.6f, 0.6f)),
						Solid = Json.Bool(d, "solid", true),
						Wall = Json.Bool(d, "wall", false),
						Unlit = Json.Bool(d, "unlit", false),
						Text = Json.Str(d, "text", ""),
						Range = Json.Num(d, "range", 25f),
						Intensity = Json.Num(d, "intensity", 2f),
						To = Json.Num(d, "to", 0f),
						Seed = Json.Int(d, "seed", 0),
						Raw = d,
					});
				}
			}
			if (t.Nodes.Count < 3)
			{
				throw new FormatException("the track needs at least 3 nodes, it has " + t.Nodes.Count);
			}
			return m;
		}

		private static Node ReadNode(Dictionary<string, object> d, Node n)
		{
			n.P = Json.Vec(d, "p", Vector3.zero);
			n.W = Mathf.Clamp(Json.Num(d, "w", n.W), 1f, 60f);
			n.Bank = Mathf.Clamp(Json.Num(d, "bank", 0f), -60f, 60f);
			n.L = Json.Str(d, "l", n.L).ToLowerInvariant();
			n.R = Json.Str(d, "r", n.R).ToLowerInvariant();
			return n;
		}

		private static Color Hex(string html)
		{
			return ColorUtility.TryParseHtmlString(html, out Color c) ? c : Color.magenta;
		}

		/// <summary>A track index of its own, the same every time for the same id: 1000-8999. Other map mods use 20-41.</summary>
		public static int StableIndex(string id)
		{
			uint h = 2166136261;
			foreach (char c in id)
			{
				h = (h ^ c) * 16777619;
			}
			return 1000 + (int)(h % 8000u);
		}
	}
}
