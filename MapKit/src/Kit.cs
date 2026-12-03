using System.Collections.Generic;
using UnityEngine;

namespace HalfGripMapKit
{
	/// <summary>Everything a map is made of before it becomes game objects: meshes by material, signs, lights, wrecks and barrels.</summary>
	internal sealed class Kit
	{
		public readonly Dictionary<string, Batch> Batches = new Dictionary<string, Batch>();
		public readonly List<Label> Labels = new List<Label>();
		public readonly List<LightSpot> Lights = new List<LightSpot>();
		public readonly List<WreckSpot> Wrecks = new List<WreckSpot>();
		public readonly List<Vector3> Barrels = new List<Vector3>();

		/// <summary>
		/// The batch for that key, made the first time it is asked for. Each batch becomes one game object, called
		/// <paramref name="objectName"/> (the key if none), under the map's root.
		/// </summary>
		public Batch Get(string key, Color color, bool collide = false, bool wall = false, bool unlit = false, string objectName = null)
		{
			if (!Batches.TryGetValue(key, out Batch b))
			{
				b = new Batch(objectName ?? key, color) { Collide = collide, Wall = wall, Unlit = unlit };
				Batches[key] = b;
			}
			return b;
		}
	}
}
