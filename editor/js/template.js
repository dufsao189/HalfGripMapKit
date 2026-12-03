// The starting point for a map's own code (src/Custom.cs in the exported mod). See docs/SCRIPTING.md.
export function customTemplate(meta, map) {
  const ns = 'Map_' + meta.id.replace(/[^A-Za-z0-9_]/g, '_');
  return `// ${map.name}: the map's own code. HalfGripTools compiles this when the game starts (C# 10).
// MapKit calls the static methods of the class named MapScript, if they are there:
//   OnBuild(GameObject root, IDictionary<string, object> map)  the map has just been built (before the race starts)
//   OnRaceStart()                                             the lights went green
//   OnLap(int lap)                                            the player started lap \`lap\`
//   OnFinish()                                                the player finished
//   OnUnload()                                                leaving the map
// Every object you named in the editor is a child of root with that name: root.transform.Find("My Gate").
// map["custom"] is the "custom" section of map.json; map["pointAt"] is a Func<float, Vector3> (a point s metres along the road).
// The full list is in docs/SCRIPTING.md.
using System;
using System.Collections.Generic;
using HalfGripTools;
using UnityEngine;

namespace ${ns}
{
	// HalfGripTools needs exactly one HalfGripMod class in a mod with code. Load runs when the game starts.
	public class MapMod : HalfGripMod
	{
		public override void Load(ModContext ctx)
		{
			MapScript.Log = ctx.Log;
			// ctx.PatchAll();   // uncomment to apply [HarmonyPatch] classes in this file
		}
	}

	public static class MapScript
	{
		internal static BepInEx.Logging.ManualLogSource Log;

		public static void OnBuild(GameObject root, IDictionary<string, object> map)
		{
			Log?.LogInfo("${map.name.replace(/"/g, '')} built, lap " + map["length"] + " m");

			// Example: spin every object whose name starts with "Spinner" (name objects in the editor), at the speed in the
			// Map panel's custom data: { "spinSpeed": 30 } is 30 degrees a second. Without it, 45.
			var custom = (Dictionary<string, object>)map["custom"];
			float speed = custom.TryGetValue("spinSpeed", out object v) && v is double d ? (float)d : 45f;
			foreach (Transform child in root.transform)
			{
				if (child.name.StartsWith("Spinner"))
				{
					child.gameObject.AddComponent<Spin>().DegreesPerSecond = speed;
				}
			}
		}

		public static void OnLap(int lap)
		{
			Log?.LogInfo("Lap " + lap);
		}
	}

	// A behaviour you can put on anything: turns it slowly about the vertical.
	public class Spin : MonoBehaviour
	{
		public float DegreesPerSecond = 45f;

		private Vector3 pivot;

		private void Start()
		{
			// Batched meshes have their vertices in world space: turn them about their own middle.
			Renderer r = GetComponent<Renderer>();
			pivot = r != null ? r.bounds.center : transform.position;
		}

		private void Update()
		{
			transform.RotateAround(pivot, Vector3.up, DegreesPerSecond * Time.deltaTime);
		}
	}
}
`;
}
