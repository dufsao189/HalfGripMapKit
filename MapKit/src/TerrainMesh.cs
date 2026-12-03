using UnityEngine;

namespace HalfGripMapKit
{
	/// <summary>
	/// The sculpted terrain: two flat-shaded triangles per cell, split corner (i, j) to (i+1, j+1) as in the editor (editor/js/terrain.js),
	/// grouped into one mesh per painted surface so each carries that surface's handling. A skirt round the edge goes down below the flat
	/// ground, so raised edges never show a gap.
	/// </summary>
	internal static class TerrainMesh
	{
		public static void Build(Kit kit, MapData map)
		{
			MapData.MapTerrain t = map.Terrain;
			if (!t.On || t.Heights == null)
			{
				return;
			}
			int n = t.Res + 1;
			float cell = t.Cell, x0 = t.CX - t.Size * 0.5f, z0 = t.CZ - t.Size * 0.5f, gy = map.Env.GroundY;
			Vector3 P(int i, int j) => new Vector3(x0 + i * cell, gy + t.Heights[j * n + i], z0 + j * cell);

			Batch[] batches = new Batch[t.SurfaceNames.Count];
			Batch For(int k)
			{
				k = Mathf.Clamp(k, 0, batches.Length - 1);
				if (batches[k] == null)
				{
					Surface s = map.SurfaceOf(t.SurfaceNames[k]);
					batches[k] = kit.Get("terrain " + s.Name, s.Color, collide: true);
					batches[k].Surface = s;
				}
				return batches[k];
			}

			for (int j = 0; j < t.Res; j++)
			{
				for (int i = 0; i < t.Res; i++)
				{
					Batch b = For(t.Paint[j * t.Res + i]);
					Vector3 a = P(i, j), bb = P(i + 1, j), c = P(i + 1, j + 1), d = P(i, j + 1);
					b.Tri(a, c, bb, Vector3.up);
					b.Tri(a, d, c, Vector3.up);
				}
			}

			Batch skirt = For(0);
			float bottom = gy - 2f;
			for (int k = 0; k < t.Res; k++)
			{
				Skirt(skirt, P(k, 0), P(k + 1, 0), bottom, Vector3.back);
				Skirt(skirt, P(k, t.Res), P(k + 1, t.Res), bottom, Vector3.forward);
				Skirt(skirt, P(0, k), P(0, k + 1), bottom, Vector3.left);
				Skirt(skirt, P(t.Res, k), P(t.Res, k + 1), bottom, Vector3.right);
			}
		}

		private static void Skirt(Batch b, Vector3 a, Vector3 c, float bottom, Vector3 outward)
		{
			if (a.y <= bottom && c.y <= bottom)
			{
				return;
			}
			b.Quad(a, c, new Vector3(c.x, bottom, c.z), new Vector3(a.x, bottom, a.z), outward);
		}
	}
}
