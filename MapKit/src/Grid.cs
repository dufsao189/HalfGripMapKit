using System.Collections.Generic;
using UnityEngine;

namespace HalfGripMapKit
{
	/// <summary>
	/// The starting grid (map.json "track.grid"): how many bots, and where everyone starts. Either laid out behind the start line
	/// (staggered in two lanes, single file, or rows of 2-4) or the author's own slots, placed anywhere. Each slot is a point on the
	/// surface and a heading; cars are dropped from <see cref="Lift"/> metres above it. The same sums are in editor/js/grid.js.
	/// </summary>
	public sealed class GridData
	{
		public const int MaxBots = 11;

		public string Layout = "staggered";   // staggered, single, rows
		public int Across = 3;                // cars side by side, for rows
		public int Bots = 5;
		public float Behind = 10f;            // the front slot, behind the start line
		public float Gap = 12f;               // between one slot (or row) and the next
		public float Lift = 1.5f;             // cars are dropped from this high above their slot
		public string PlayerAt = "back";      // back or front (laid-out grids)
		public bool Custom;                   // the author's own slots instead
		public readonly List<Slot> Slots = new List<Slot>();

		public sealed class Slot
		{
			public Vector3 P;
			public float Yaw;                 // degrees, Unity's (0 = +Z)
			public bool Player;
		}

		/// <summary>Every slot, front first, and which one is the player's.</summary>
		public List<Slot> Resolve(Curve road, float start, out int player)
		{
			List<Slot> list = new List<Slot>();
			if (Custom && Slots.Count > 0)
			{
				list.AddRange(Slots);
				player = list.FindIndex(x => x.Player);
				if (player < 0)
				{
					player = list.Count - 1;
				}
				return list;
			}
			int total = Bots + 1;
			int across = Layout == "rows" ? Mathf.Clamp(Across, 2, 4) : Layout == "single" ? 1 : 2;
			for (int n = 0; n < total; n++)
			{
				float s, side;
				if (Layout == "staggered")
				{
					s = start - Behind - Gap * n;
					side = Mathf.Min(6f, road.WidthAt(s) * 0.45f) * (n % 2 == 0 ? -1f : 1f);
				}
				else
				{
					int row = n / across, col = n % across;
					s = start - Behind - Gap * row;
					float lane = Mathf.Min(7f, road.WidthAt(s) * 2f * 0.85f / across);
					side = (col - (across - 1) * 0.5f) * lane;
				}
				Vector3 f = road.ForwardAt(s);
				list.Add(new Slot
				{
					P = road.PointAt(s) + road.RightAt(s) * side + Vector3.up * TrackMesh.Lift,
					Yaw = Mathf.Atan2(f.x, f.z) * Mathf.Rad2Deg,
				});
			}
			player = PlayerAt == "front" ? 0 : list.Count - 1;
			return list;
		}

		public static void Read(Dictionary<string, object> d, GridData g)
		{
			g.Layout = Json.Str(d, "layout", g.Layout).ToLowerInvariant();
			if (g.Layout != "staggered" && g.Layout != "single" && g.Layout != "rows")
			{
				g.Layout = "staggered";
			}
			g.Across = Mathf.Clamp(Json.Int(d, "across", g.Across), 2, 4);
			g.Bots = Mathf.Clamp(Json.Int(d, "bots", g.Bots), 0, MaxBots);
			g.Behind = Mathf.Clamp(Json.Num(d, "behind", g.Behind), 0f, 500f);
			g.Gap = Mathf.Clamp(Json.Num(d, "gap", g.Gap), 4f, 100f);
			g.Lift = Mathf.Clamp(Json.Num(d, "lift", g.Lift), 0f, 10f);
			g.PlayerAt = Json.Str(d, "playerAt", g.PlayerAt).ToLowerInvariant() == "front" ? "front" : "back";
			g.Custom = Json.Bool(d, "custom", false);
			foreach (object o in Json.List(d, "slots"))
			{
				if (o is Dictionary<string, object> s && g.Slots.Count <= MaxBots)
				{
					g.Slots.Add(new Slot { P = Json.Vec(s, "p", Vector3.zero), Yaw = Json.Num(s, "yaw", 0f), Player = Json.Bool(s, "player", false) });
				}
			}
			if (g.Custom && g.Slots.Count == 0)
			{
				g.Custom = false;
			}
		}
	}
}
