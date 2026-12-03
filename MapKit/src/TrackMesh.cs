using UnityEngine;

namespace HalfGripMapKit
{
	/// <summary>
	/// The road and what runs along it, from the curve: the road slab, kerbs, barriers and walls on each side (as each node says), a dashed
	/// centre line, a chequered start line, pillars under raised road, and the ground. Sizes are the editor's (editor/js/preview.js).
	/// </summary>
	internal static class TrackMesh
	{
		public const float Lift = 0.05f;          // the road's top above its curve, so a road at ground height does not flicker into the ground
		public const float KerbWidth = 2.4f;
		public const float BarrierHeight = 1.6f;
		public const float BarrierThick = 0.8f;
		public const float WallHeight = 4.5f;
		public const float WallThick = 1.2f;
		public const float SupportEvery = 24f;

		public static void Build(Kit kit, MapData map, Curve road)
		{
			MapData.TrackData t = map.Track;
			Batch kerbA = kit.Get("kerbs a", t.KerbA, collide: true);
			Batch kerbB = kit.Get("kerbs b", t.KerbB, collide: true);
			kerbA.Surface = kerbB.Surface = map.SurfaceOf("asphalt");
			Batch barrier = kit.Get("barriers", t.Barrier, collide: true, wall: true);
			Batch wall = kit.Get("walls", t.Wall, collide: true, wall: true);
			Batch line = kit.Get("centre line", t.Line);
			int n = road.Count;
			int segs = road.Closed ? n : n - 1;
			for (int i = 0; i < segs; i++)
			{
				int j = (i + 1) % n;
				Vector3 pa = road.P[i] + road.Up(i) * Lift;
				Vector3 pb = road.P[j] + road.Up(j) * Lift;
				Vector3 ra = road.Right(i);
				Vector3 rb = road.Right(j);
				Vector3 ua = road.Up(i);
				Vector3 ub = road.Up(j);
				float wa = road.W[i];
				float wb = road.W[j];

				// The slab: top, bottom and both sides.
				Vector3 la = pa - ra * wa, lb = pb - rb * wb, rra = pa + ra * wa, rrb = pb + rb * wb;
				Vector3 da = -ua * t.Thickness, db = -ub * t.Thickness;
				MapData.Node node = map.Track.Nodes[road.Seg[i]];
				// One batch per surface: each gets that surface's handling. Asphalt keeps the track's road colour.
				Surface surface = map.SurfaceOf(node.Surface);
				Batch slab = kit.Get("road " + surface.Name, surface.Name == "asphalt" ? t.Road : surface.Color, collide: true);
				slab.Surface = surface;
				slab.Quad(la, lb, rrb, rra, (ua + ub) * 0.5f);
				slab.Quad(la + da, lb + db, rrb + db, rra + da, -(ua + ub) * 0.5f);
				slab.Quad(la, lb, lb + db, la + da, -(ra + rb));
				slab.Quad(rra, rrb, rrb + db, rra + da, ra + rb);

				float mid = (road.Cum[i] + (j > i ? road.Cum[j] : road.Length)) * 0.5f;
				Side(node.L, -1f);
				Side(node.R, 1f);

				if (t.CenterLine && surface.Name == "asphalt" && Mathf.Repeat(mid, 12f) < 6f)
				{
					Ribbon(line, pa, pb, ra, rb, ua, ub, -0.2f, 0.2f, 0.03f);
				}

				void Side(string style, float sign)
				{
					if (string.IsNullOrEmpty(style) || style == "none")
					{
						return;
					}
					float off = 0f;
					if (style.Contains("kerb"))
					{
						Batch k = Mathf.Repeat(mid, 8f) < 4f ? kerbA : kerbB;
						Ribbon(k, pa, pb, ra, rb, ua, ub, sign * wa, sign * (wa + KerbWidth), 0.06f, sign * wb, sign * (wb + KerbWidth));
						// The kerb's outer face, down to the slab's underside.
						Vector3 oa = pa + ra * sign * (wa + KerbWidth) + ua * 0.06f;
						Vector3 ob = pb + rb * sign * (wb + KerbWidth) + ub * 0.06f;
						k.Quad(oa, ob, ob + db, oa + da, (ra + rb) * sign);
						off = KerbWidth;
					}
					if (style.Contains("wall"))
					{
						Rail(wall, pa, pb, ra * sign, rb * sign, wa + off, wb + off, WallThick, WallHeight);
					}
					else if (style.Contains("barrier"))
					{
						Rail(barrier, pa, pb, ra * sign, rb * sign, wa + off, wb + off, BarrierThick, BarrierHeight);
					}
				}
			}

			StartLine(kit, road, t.Start);
			if (t.Supports)
			{
				Supports(kit, map, road);
			}
			if (map.Env.Ground)
			{
				Vector3 lo = Vector3.positiveInfinity, hi = Vector3.negativeInfinity;
				foreach (Vector3 p in road.P)
				{
					lo = Vector3.Min(lo, p);
					hi = Vector3.Max(hi, p);
				}
				Vector3 c = (lo + hi) * 0.5f;
				float h = map.Env.GroundSize * 0.5f;
				float y = map.Env.GroundY;
				Batch g = kit.Get("ground", map.Env.GroundColor, collide: true);
				g.Surface = map.SurfaceOf(map.Env.GroundSurface);
				// Under the terrain, the flat ground sits a little lower, so the two never flicker into each other.
				float under = map.Terrain.On ? 0.3f : 0f;
				g.Span(c.x - h, y - 4f - under, c.z - h, c.x + h, y - under, c.z + h);
			}
		}

		/// <summary>A strip on the road surface between two offsets across it (at each end), raised a little.</summary>
		private static void Ribbon(Batch b, Vector3 pa, Vector3 pb, Vector3 ra, Vector3 rb, Vector3 ua, Vector3 ub, float a0, float a1, float lift, float? b0 = null, float? b1 = null)
		{
			float c0 = b0 ?? a0, c1 = b1 ?? a1;
			b.Quad(pa + ra * a0 + ua * lift, pb + rb * c0 + ub * lift, pb + rb * c1 + ub * lift, pa + ra * a1 + ua * lift, (ua + ub) * 0.5f);
		}

		/// <summary>An upright rail (barrier or wall) whose inner face stands <paramref name="wa"/>/<paramref name="wb"/> out from the centre along the side vector.</summary>
		private static void Rail(Batch b, Vector3 pa, Vector3 pb, Vector3 sa, Vector3 sb, float wa, float wb, float thick, float height)
		{
			Vector3 ia = pa + sa * wa - Vector3.up * 0.3f;
			Vector3 ib = pb + sb * wb - Vector3.up * 0.3f;
			Vector3 oa = ia + Flat(sa) * thick;
			Vector3 ob = ib + Flat(sb) * thick;
			Vector3 h = Vector3.up * (height + 0.3f);
			b.Quad(ia, ib, ib + h, ia + h, -(sa + sb));
			b.Quad(oa, ob, ob + h, oa + h, sa + sb);
			b.Quad(ia + h, ib + h, ob + h, oa + h, Vector3.up);
		}

		private static Vector3 Flat(Vector3 v)
		{
			v.y = 0f;
			return v.sqrMagnitude > 1e-6f ? v.normalized : Vector3.right;
		}

		/// <summary>Black and white squares across the road at the start line.</summary>
		private static void StartLine(Kit kit, Curve road, float start)
		{
			Batch white = kit.Get("start line white", Color.white);
			Batch black = kit.Get("start line black", new Color(0.05f, 0.05f, 0.05f));
			const float Square = 1.5f;
			for (int row = 0; row < 2; row++)
			{
				float s0 = start - Square + row * Square;
				float s1 = s0 + Square;
				Vector3 pa = road.PointAt(s0), pb = road.PointAt(s1);
				Vector3 ra = road.RightAt(s0), rb = road.RightAt(s1);
				Vector3 ua = Vector3.Cross(road.ForwardAt(s0), ra).normalized, ub = Vector3.Cross(road.ForwardAt(s1), rb).normalized;
				float w = road.WidthAt(start);
				int cols = Mathf.Max(2, Mathf.RoundToInt(2f * w / Square));
				for (int c = 0; c < cols; c++)
				{
					float a0 = -w + 2f * w * c / cols, a1 = -w + 2f * w * (c + 1) / cols;
					Ribbon((row + c) % 2 == 0 ? white : black, pa + ua * Lift, pb + ub * Lift, ra, rb, ua, ub, a0, a1, 0.04f);
				}
			}
		}

		/// <summary>Pillars under the road wherever it is more than 2 m off the ground: one in the middle, or two on a wide road.</summary>
		private static void Supports(Kit kit, MapData map, Curve road)
		{
			Batch b = kit.Get("supports", map.Track.Support, collide: true);
			float end = road.Closed ? road.Length : road.Cum[road.Cum.Length - 1];
			for (float s = SupportEvery * 0.5f; s < end; s += SupportEvery)
			{
				Vector3 p = road.PointAt(s);
				Vector3 r = road.RightAt(s);
				float w = road.WidthAt(s);
				float[] offsets = w > 9f ? new[] { -w * 0.55f, w * 0.55f } : new[] { 0f };
				foreach (float o in offsets)
				{
					Vector3 at = p + r * o;
					float ground = map.GroundAt(at.x, at.z);
					float top = at.y - map.Track.Thickness + 0.2f;
					if (top - ground < 2f)
					{
						continue;
					}
					b.Span(at.x - 1f, ground - 0.5f, at.z - 1f, at.x + 1f, top, at.z + 1f);
				}
			}
		}
	}
}
