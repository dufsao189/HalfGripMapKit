using System;
using System.Collections.Generic;
using UnityEngine;

namespace HalfGripMapKit
{
	/// <summary>
	/// All the triangles of one material. Faces have their own vertices (flat normals) and are wound toward a hint direction,
	/// so no call has to get the winding right by hand.
	/// </summary>
	internal sealed class Batch
	{
		public readonly string Name;
		public readonly Color Color;
		public bool Collide;
		public bool Wall;
		public bool Unlit;
		public Surface Surface;   // drivable: its collider gets the game's handling for this surface

		private readonly List<Vector3> verts = new List<Vector3>();
		private readonly List<int> tris = new List<int>();

		public Batch(string name, Color color)
		{
			Name = name;
			Color = color;
		}

		public int Count => verts.Count;

		public void Quad(Vector3 a, Vector3 b, Vector3 c, Vector3 d, Vector3 hint)
		{
			if (Vector3.Dot(Vector3.Cross(b - a, c - a), hint) < 0f)
			{
				Vector3 swap = b;
				b = d;
				d = swap;
			}
			int i = verts.Count;
			verts.Add(a);
			verts.Add(b);
			verts.Add(c);
			verts.Add(d);
			tris.Add(i);
			tris.Add(i + 1);
			tris.Add(i + 2);
			tris.Add(i);
			tris.Add(i + 2);
			tris.Add(i + 3);
		}

		public void Tri(Vector3 a, Vector3 b, Vector3 c, Vector3 hint)
		{
			if (Vector3.Dot(Vector3.Cross(b - a, c - a), hint) < 0f)
			{
				Vector3 swap = b;
				b = c;
				c = swap;
			}
			int i = verts.Count;
			verts.Add(a);
			verts.Add(b);
			verts.Add(c);
			tris.Add(i);
			tris.Add(i + 1);
			tris.Add(i + 2);
		}

		public void Box(Vector3 center, Vector3 size)
		{
			Box(center, size, Quaternion.identity);
		}

		public void Box(Vector3 center, Vector3 size, Quaternion rotation)
		{
			Vector3 h = size * 0.5f;
			Vector3 x = rotation * new Vector3(h.x, 0f, 0f);
			Vector3 y = rotation * new Vector3(0f, h.y, 0f);
			Vector3 z = rotation * new Vector3(0f, 0f, h.z);
			Face(center, x, y, z);
			Face(center, -x, y, z);
			Face(center, y, x, z);
			Face(center, -y, x, z);
			Face(center, z, x, y);
			Face(center, -z, x, y);
		}

		/// <summary>An axis-aligned box from two corners.</summary>
		public void Span(float x0, float y0, float z0, float x1, float y1, float z1)
		{
			Box(new Vector3((x0 + x1) * 0.5f, (y0 + y1) * 0.5f, (z0 + z1) * 0.5f), new Vector3(Mathf.Abs(x1 - x0), Mathf.Abs(y1 - y0), Mathf.Abs(z1 - z0)));
		}

		private void Face(Vector3 center, Vector3 normal, Vector3 u, Vector3 v)
		{
			Vector3 c = center + normal;
			Quad(c - u - v, c + u - v, c + u + v, c - u + v, normal);
		}






		public Mesh ToMesh()
		{
			Mesh mesh = new Mesh { name = "MapKit_" + Name, indexFormat = UnityEngine.Rendering.IndexFormat.UInt32 };
			mesh.SetVertices(verts);
			mesh.SetTriangles(tris, 0);
			mesh.RecalculateNormals();
			mesh.RecalculateBounds();
			return mesh;
		}
	}


	internal struct Label
	{
		public string Text;
		public Vector3 Pos;
		public Vector3 Facing;   // the way the text looks: toward whoever should read it
		public Vector2 Size;
		public Color Color;
	}

	internal struct LightSpot
	{
		public Vector3 Pos;
		public Color Color;
		public float Range;
		public float Intensity;
	}

	internal struct WreckSpot
	{
		public Vector3 Pos;     // on the floor
		public float Yaw;       // which way the nose points
		public float Roll;
		public int Seed;
	}

	internal static class Pal
	{
		public static readonly Color ConcreteDark = new Color(0.30f, 0.29f, 0.28f);
	}
}
