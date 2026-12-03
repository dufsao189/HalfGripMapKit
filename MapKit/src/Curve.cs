using System.Collections.Generic;
using UnityEngine;

namespace HalfGripMapKit
{
	/// <summary>
	/// A road (or a hand-drawn AI path) as a dense polyline: a centripetal Catmull-Rom curve through the nodes, sampled about every 2 m,
	/// width and banking eased from node to node. The editor (editor/js/curve.js) does exactly the same sums, so a distance along the
	/// road ("s": start line, AI zones, reset targets) means the same place in both.
	/// </summary>
	public sealed class Curve
	{
		public readonly List<Vector3> P = new List<Vector3>();
		public readonly List<float> W = new List<float>();
		public readonly List<float> Bank = new List<float>();
		public readonly List<int> Seg = new List<int>();   // the node each sample comes after
		public float[] Cum;
		public float Length;   // round to the first point again when closed
		public bool Closed;

		public int Count => P.Count;

		public static Curve Build(IList<MapData.Node> nodes, bool closed)
		{
			Curve c = new Curve { Closed = closed };
			int n = nodes.Count;
			int segs = closed ? n : n - 1;
			for (int i = 0; i < segs; i++)
			{
				MapData.Node a = nodes[i];
				MapData.Node b = nodes[(i + 1) % n];
				Vector3 p1 = a.P;
				Vector3 p2 = b.P;
				Vector3 p0 = closed ? nodes[(i - 1 + n) % n].P : i == 0 ? 2f * p1 - p2 : nodes[i - 1].P;
				Vector3 p3 = closed ? nodes[(i + 2) % n].P : i + 2 >= n ? 2f * p2 - p1 : nodes[i + 2].P;
				int k = Mathf.Max(2, Mathf.CeilToInt(Vector3.Distance(p1, p2) / 2f));
				for (int j = 0; j < k; j++)
				{
					float t = j / (float)k;
					float e = t * t * (3f - 2f * t);
					c.P.Add(CatmullRom(p0, p1, p2, p3, t));
					c.W.Add(Mathf.Lerp(a.W, b.W, e));
					c.Bank.Add(Mathf.Lerp(a.Bank, b.Bank, e));
					c.Seg.Add(i);
				}
			}
			if (!closed)
			{
				MapData.Node last = nodes[n - 1];
				c.P.Add(last.P);
				c.W.Add(last.W);
				c.Bank.Add(last.Bank);
				c.Seg.Add(n - 1);
			}
			c.Cum = new float[c.P.Count];
			for (int i = 1; i < c.P.Count; i++)
			{
				c.Cum[i] = c.Cum[i - 1] + Vector3.Distance(c.P[i - 1], c.P[i]);
			}
			c.Length = c.Cum[c.Cum.Length - 1] + (closed ? Vector3.Distance(c.P[c.P.Count - 1], c.P[0]) : 0f);
			return c;
		}

		/// <summary>Centripetal (alpha 0.5) Catmull-Rom between p1 and p2, Barry-Goldman form.</summary>
		private static Vector3 CatmullRom(Vector3 p0, Vector3 p1, Vector3 p2, Vector3 p3, float u)
		{
			float t0 = 0f;
			float t1 = t0 + Knot(p0, p1);
			float t2 = t1 + Knot(p1, p2);
			float t3 = t2 + Knot(p2, p3);
			float t = Mathf.Lerp(t1, t2, u);
			Vector3 a1 = (t1 - t) / (t1 - t0) * p0 + (t - t0) / (t1 - t0) * p1;
			Vector3 a2 = (t2 - t) / (t2 - t1) * p1 + (t - t1) / (t2 - t1) * p2;
			Vector3 a3 = (t3 - t) / (t3 - t2) * p2 + (t - t2) / (t3 - t2) * p3;
			Vector3 b1 = (t2 - t) / (t2 - t0) * a1 + (t - t0) / (t2 - t0) * a2;
			Vector3 b2 = (t3 - t) / (t3 - t1) * a2 + (t - t1) / (t3 - t1) * a3;
			return (t2 - t) / (t2 - t1) * b1 + (t - t1) / (t2 - t1) * b2;
		}

		private static float Knot(Vector3 a, Vector3 b)
		{
			return Mathf.Max(1e-3f, Mathf.Sqrt(Vector3.Distance(a, b)));
		}

		private int Wrap(int i)
		{
			int n = P.Count;
			return Closed ? ((i % n) + n) % n : Mathf.Clamp(i, 0, n - 1);
		}

		/// <summary>The direction of travel at sample i.</summary>
		public Vector3 Forward(int i)
		{
			Vector3 f = P[Wrap(i + 1)] - P[Wrap(i - 1)];
			return f.sqrMagnitude > 1e-8f ? f.normalized : Vector3.forward;
		}

		/// <summary>Right across the road at sample i, tilted by the banking.</summary>
		public Vector3 Right(int i)
		{
			Vector3 f = Forward(i);
			Vector3 flat = new Vector3(f.z, 0f, -f.x);
			flat = flat.sqrMagnitude > 1e-8f ? flat.normalized : Vector3.right;
			float b = Bank[i] * Mathf.Deg2Rad;
			return (flat * Mathf.Cos(b) - Vector3.up * Mathf.Sin(b)).normalized;
		}

		/// <summary>The road's up at sample i.</summary>
		public Vector3 Up(int i)
		{
			Vector3 u = Vector3.Cross(Forward(i), Right(i));
			return u.y < 0f ? -u : u;
		}

		/// <summary>s brought into the road's range: round the loop when closed, clamped otherwise.</summary>
		public float Norm(float s)
		{
			return Closed ? Mathf.Repeat(s, Length) : Mathf.Clamp(s, 0f, Cum[Cum.Length - 1]);
		}

		/// <summary>The sample before s and how far on toward the next.</summary>
		public int Locate(float s, out float t)
		{
			s = Norm(s);
			int i = System.Array.BinarySearch(Cum, s);
			if (i < 0)
			{
				i = ~i - 1;
			}
			i = Mathf.Clamp(i, 0, P.Count - 1);
			float next = i + 1 < Cum.Length ? Cum[i + 1] : Length;
			t = next - Cum[i] > 1e-5f ? Mathf.Clamp01((s - Cum[i]) / (next - Cum[i])) : 0f;
			if (!Closed && i == P.Count - 1)
			{
				t = 0f;
			}
			return i;
		}

		public Vector3 PointAt(float s)
		{
			int i = Locate(s, out float t);
			return Vector3.Lerp(P[i], P[Wrap(i + 1)], t);
		}

		public Vector3 RightAt(float s)
		{
			int i = Locate(s, out float t);
			return Vector3.Slerp(Right(i), Right(Wrap(i + 1)), t).normalized;
		}

		public Vector3 ForwardAt(float s)
		{
			int i = Locate(s, out float t);
			return Vector3.Slerp(Forward(i), Forward(Wrap(i + 1)), t).normalized;
		}

		public float WidthAt(float s)
		{
			int i = Locate(s, out float t);
			return Mathf.Lerp(W[i], W[Wrap(i + 1)], t);
		}

		/// <summary>The distance along this curve of the sample nearest to p (heights weighted like the game's lookups).</summary>
		public float Project(Vector3 p, float heightWeight)
		{
			float best = float.PositiveInfinity;
			int at = 0;
			for (int i = 0; i < P.Count; i++)
			{
				Vector3 d = P[i] - p;
				d.y *= heightWeight;
				float q = d.sqrMagnitude;
				if (q < best)
				{
					best = q;
					at = i;
				}
			}
			return Cum[at];
		}
	}
}
