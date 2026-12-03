using System;
using System.Collections.Generic;
using UnityEngine;

namespace HalfGripMapKit
{
	/// <summary>
	/// The map's objects. A prop's position is the middle of its base (it stands on that point), rotated by its Euler angles and sized by
	/// its scale. Shapes are made of flat-shaded triangles like the road; the editor draws the same shapes (editor/js/props.js).
	/// Props with a name each become their own game object of that name (so a script can find them); the rest are batched by colour.
	/// </summary>
	internal static class Props
	{
		public static readonly string[] Shapes = { "box", "ramp", "cylinder", "cone", "tree", "rock", "tyres", "sign" };

		public static void Build(Kit kit, MapData map, List<ResetSpot> resets)
		{
			for (int index = 0; index < map.Props.Count; index++)
			{
				MapData.Prop p = map.Props[index];
				Quaternion q = Quaternion.Euler(p.Rot);
				Matrix4x4 m = Matrix4x4.TRS(p.P, q, Vector3.one);
				Vector3 s = new Vector3(Mathf.Max(0.05f, Mathf.Abs(p.S.x)), Mathf.Max(0.05f, Mathf.Abs(p.S.y)), Mathf.Max(0.05f, Mathf.Abs(p.S.z)));
				bool named = !string.IsNullOrEmpty(p.Name);

				Batch B(string part, Color color, bool solid, bool unlit = false)
				{
					string key = named ? "prop " + index + " " + part : "props " + part + " " + ColorUtility.ToHtmlStringRGB(color) + (solid ? " solid" : "") + (p.Wall ? " wall" : "") + (unlit ? " unlit" : "");
					string objectName = named ? (part == "main" ? p.Name : p.Name + " " + part) : null;
					return kit.Get(key, color, collide: solid, wall: solid && p.Wall, unlit: unlit, objectName: objectName);
				}

				switch (p.Type)
				{
					case "box":
						Box(B("main", p.Color, p.Solid, p.Unlit), m, new Vector3(0f, s.y * 0.5f, 0f), s);
						break;
					case "ramp":
						Ramp(B("main", p.Color, p.Solid, p.Unlit), m, s);
						break;
					case "cylinder":
						Frustum(B("main", p.Color, p.Solid, p.Unlit), m, s.x * 0.5f, s.z * 0.5f, s.x * 0.5f, s.z * 0.5f, 0f, s.y, 20);
						break;
					case "cone":
						Frustum(B("main", p.Color, p.Solid, p.Unlit), m, s.x * 0.5f, s.z * 0.5f, s.x * 0.08f, s.z * 0.08f, 0f, s.y, 14);
						Box(B("base", new Color(0.1f, 0.1f, 0.1f), p.Solid), m, new Vector3(0f, s.y * 0.03f, 0f), new Vector3(s.x * 1.15f, s.y * 0.06f, s.z * 1.15f));
						break;
					case "tree":
						Frustum(B("trunk", new Color(0.33f, 0.22f, 0.13f), p.Solid), m, s.x * 0.09f, s.z * 0.09f, s.x * 0.07f, s.z * 0.07f, 0f, s.y * 0.4f, 8);
						Frustum(B("leaves", p.Color, false), m, s.x * 0.5f, s.z * 0.5f, 0f, 0f, s.y * 0.22f, s.y, 9);
						break;
					case "rock":
						Rock(B("main", p.Color, p.Solid, p.Unlit), m, s, p.Seed != 0 ? p.Seed : index * 7919 + 1);
						break;
					case "tyres":
						int layers = Mathf.Max(1, Mathf.RoundToInt(s.y / 0.7f));
						for (int k = 0; k < layers; k++)
						{
							Frustum(B("main", p.Color, p.Solid), m, s.x * 0.5f, s.z * 0.5f, s.x * 0.5f, s.z * 0.5f, s.y * k / layers, s.y * (k + 0.85f) / layers, 14);
						}
						break;
					case "sign":
						Box(B("main", p.Color, p.Solid), m, new Vector3(0f, s.y * 0.5f, 0f), new Vector3(s.x, s.y, Mathf.Min(s.z, 0.6f)));
						if (!string.IsNullOrEmpty(p.Text))
						{
							Vector3 facing = q * Vector3.forward;
							kit.Labels.Add(new Label
							{
								Text = p.Text,
								Pos = m.MultiplyPoint3x4(new Vector3(0f, s.y * 0.5f, Mathf.Min(s.z, 0.6f) * 0.5f + 0.05f)),
								Facing = facing,
								Size = new Vector2(s.x * 0.92f, s.y * 0.85f),
								Color = Json.Color(p.Raw, "textColor", Color.white),
							});
						}
						break;
					case "light":
						kit.Lights.Add(new LightSpot { Pos = p.P, Color = p.Color, Range = Mathf.Max(1f, p.Range), Intensity = Mathf.Max(0f, p.Intensity) });
						break;
					case "barrel":
						kit.Barrels.Add(p.P);
						break;
					case "wreck":
						kit.Wrecks.Add(new WreckSpot { Pos = p.P, Yaw = p.Rot.y, Roll = p.Rot.z, Seed = p.Seed != 0 ? p.Seed : index * 104729 + 3 });
						break;
					case "reset":
						resets.Add(new ResetSpot { Pos = p.P, Yaw = p.Rot.y, Size = new Vector2(s.x, s.z), To = p.To, Name = named ? p.Name : "Reset zone " + index });
						break;
					default:
						Mod.Log.LogWarning(map.DisplayName + ": object " + index + " has an unknown type '" + p.Type + "', left out");
						break;
				}
			}
		}

		private static void Box(Batch b, Matrix4x4 m, Vector3 center, Vector3 size)
		{
			Vector3 h = size * 0.5f;
			Vector3 c = m.MultiplyPoint3x4(center);
			Vector3 x = m.MultiplyVector(new Vector3(h.x, 0f, 0f));
			Vector3 y = m.MultiplyVector(new Vector3(0f, h.y, 0f));
			Vector3 z = m.MultiplyVector(new Vector3(0f, 0f, h.z));
			foreach ((Vector3 n, Vector3 u, Vector3 v) in new[] { (x, y, z), (-x, y, z), (y, x, z), (-y, x, z), (z, x, y), (-z, x, y) })
			{
				Vector3 f = c + n;
				b.Quad(f - u - v, f + u - v, f + u + v, f - u + v, n);
			}
		}

		/// <summary>A wedge: flat at the -Z end, rising to its full height at the +Z end.</summary>
		private static void Ramp(Batch b, Matrix4x4 m, Vector3 s)
		{
			float x = s.x * 0.5f, z = s.z * 0.5f;
			Vector3 P(float px, float py, float pz) => m.MultiplyPoint3x4(new Vector3(px, py, pz));
			Vector3 a0 = P(-x, 0f, -z), a1 = P(x, 0f, -z), b0 = P(-x, 0f, z), b1 = P(x, 0f, z), t0 = P(-x, s.y, z), t1 = P(x, s.y, z);
			Vector3 up = m.MultiplyVector(new Vector3(0f, s.z, -s.y));
			b.Quad(a0, a1, t1, t0, up);
			b.Quad(a0, a1, b1, b0, m.MultiplyVector(Vector3.down));
			b.Quad(b0, b1, t1, t0, m.MultiplyVector(Vector3.forward));
			b.Tri(a0, b0, t0, m.MultiplyVector(Vector3.left));
			b.Tri(a1, b1, t1, m.MultiplyVector(Vector3.right));
		}

		/// <summary>A cylinder or cone between two heights, closed at both ends (a cone's tip has radius 0).</summary>
		private static void Frustum(Batch b, Matrix4x4 m, float rx0, float rz0, float rx1, float rz1, float y0, float y1, int sides)
		{
			Vector3 c0 = m.MultiplyPoint3x4(new Vector3(0f, y0, 0f));
			Vector3 c1 = m.MultiplyPoint3x4(new Vector3(0f, y1, 0f));
			Vector3 up = m.MultiplyVector(Vector3.up);
			for (int i = 0; i < sides; i++)
			{
				float a = i * Mathf.PI * 2f / sides, a2 = (i + 1) * Mathf.PI * 2f / sides;
				Vector3 d = new Vector3(Mathf.Cos(a), 0f, Mathf.Sin(a)), d2 = new Vector3(Mathf.Cos(a2), 0f, Mathf.Sin(a2));
				Vector3 lo = m.MultiplyPoint3x4(new Vector3(d.x * rx0, y0, d.z * rz0));
				Vector3 lo2 = m.MultiplyPoint3x4(new Vector3(d2.x * rx0, y0, d2.z * rz0));
				Vector3 hi = m.MultiplyPoint3x4(new Vector3(d.x * rx1, y1, d.z * rz1));
				Vector3 hi2 = m.MultiplyPoint3x4(new Vector3(d2.x * rx1, y1, d2.z * rz1));
				Vector3 outward = m.MultiplyVector(d + d2);
				if (rx1 > 1e-4f || rz1 > 1e-4f)
				{
					b.Quad(lo, lo2, hi2, hi, outward);
					b.Tri(c1, hi, hi2, up);
				}
				else
				{
					b.Tri(lo, lo2, c1, outward);
				}
				b.Tri(c0, lo, lo2, -up);
			}
		}

		/// <summary>A lumpy boulder: a sphere of 4 x 8 facets with its points pushed in and out, the same for the same seed.</summary>
		private static void Rock(Batch b, Matrix4x4 m, Vector3 s, int seed)
		{
			System.Random rng = new System.Random(seed);
			const int Rings = 4, Segs = 8;
			Vector3[,] v = new Vector3[Rings + 1, Segs];
			for (int r = 0; r <= Rings; r++)
			{
				float phi = Mathf.PI * r / Rings;
				for (int k = 0; k < Segs; k++)
				{
					float th = Mathf.PI * 2f * k / Segs;
					float j = r == 0 || r == Rings ? 1f : 0.75f + (float)rng.NextDouble() * 0.5f;
					Vector3 d = new Vector3(Mathf.Sin(phi) * Mathf.Cos(th), Mathf.Cos(phi), Mathf.Sin(phi) * Mathf.Sin(th)) * j;
					v[r, k] = m.MultiplyPoint3x4(new Vector3(d.x * s.x * 0.5f, (d.y * 0.5f + 0.5f) * s.y, d.z * s.z * 0.5f));
				}
			}
			Vector3 center = m.MultiplyPoint3x4(new Vector3(0f, s.y * 0.5f, 0f));
			for (int r = 0; r < Rings; r++)
			{
				for (int k = 0; k < Segs; k++)
				{
					int k2 = (k + 1) % Segs;
					Vector3 a = v[r, k], bb = v[r, k2], c = v[r + 1, k2], d = v[r + 1, k];
					Vector3 hint = (a + bb + c + d) * 0.25f - center;
					if (r == 0)
					{
						b.Tri(a, c, d, hint);
					}
					else if (r == Rings - 1)
					{
						b.Tri(a, bb, c, hint);
					}
					else
					{
						b.Quad(a, bb, c, d, hint);
					}
				}
			}
		}
	}

	internal struct ResetSpot
	{
		public Vector3 Pos;
		public float Yaw;
		public Vector2 Size;
		public float To;
		public string Name;
	}
}
