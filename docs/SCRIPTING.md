# Scripting a map

A map can carry its own C#: everything in its `src/` folder. HalfGripTools compiles it when the game starts (C# 10, Release, unsafe
allowed) against the game's own assemblies (`Assembly-CSharp`, Unity, TextMeshPro...), BepInEx, Harmony and HalfGripTools. Compile
errors are written to `BepInEx/LogOutput.log` and the map's code is then off (the map itself still loads).

In the editor: Map panel → **Add a script**, then the **Code** tab. Or write `src/Custom.cs` by hand.

## The rules

1. Exactly **one** class deriving from `HalfGripTools.HalfGripMod` (HalfGripTools refuses a mod with code and none, or two). Its
   `Load(ModContext ctx)` runs when the game starts: `ctx.Log`, `ctx.Config`, `ctx.Harmony`, `ctx.PatchAll()`.
2. HalfGripTools compiles each mod on its own, so a map's code **cannot see MapKit's types**. MapKit finds a class named
   **`MapScript`** (any namespace) in the map's compiled code and calls its static methods by name. A method may take fewer
   parameters than listed; it gets the first ones.
3. Put the code in a namespace of its own (the template uses `Map_<id>`), so two maps' classes never clash.

## Hooks

| Method | When |
|---|---|
| `OnBuild(GameObject root, IDictionary<string, object> map)` | The map has just been built for a race, before the lights. |
| `OnRaceStart()` | The lights went green. |
| `OnLap(int lap)` | The player's lap count changed (also once at the start). |
| `OnFinish()` | The player finished. |
| `OnUnload()` | Leaving the map (the next scene loads). |

`root` is the map's root object (`MapKit <id>`). Each **named** object from the editor is a child of it with that name:
`root.transform.Find("Spinner Blade")`. Its mesh has world-space vertices and its transform sits at the origin, so turn it about its
renderer's `bounds.center` (as the template's `Spin` does), not its position.

`map` holds:

| Key | Type | |
|---|---|---|
| `id`, `name`, `folder` | `string` | The map's id, display name, and folder on disk. |
| `custom` | `Dictionary<string, object>` | map.json's `custom` section (numbers are `double`, arrays `List<object>`). |
| `trackManager` | `TrackManager` | The game's race manager: cars, laps, AI. |
| `length` | `float` | Lap length, m. |
| `start` | `float` | The start line, along the road. |
| `pointAt`, `rightAt`, `forwardAt` | `Func<float, Vector3>` | The road at a distance along it. |
| `widthAt` | `Func<float, float>` | Half width there. |
| `roadS` | `Func<Vector3, float>` | Where along the road a point is nearest to. |
| `log` | `Action<string>` | Writes to the log under MapKit's name. |

## Example

```csharp
public static class MapScript
{
	public static void OnBuild(GameObject root, IDictionary<string, object> map)
	{
		var custom = (Dictionary<string, object>)map["custom"];
		float speed = custom.TryGetValue("spinSpeed", out object v) ? (float)(double)v : 45f;
		Transform blade = root.transform.Find("Spinner Blade");
		if (blade != null)
		{
			blade.gameObject.AddComponent<Spin>().DegreesPerSecond = speed;
		}

		// A ring of lights every 100 m round the lap.
		var pointAt = (Func<float, Vector3>)map["pointAt"];
		for (float s = 0f; s < (float)map["length"]; s += 100f)
		{
			var go = new GameObject("Lap light");
			go.transform.SetParent(root.transform, false);
			go.transform.position = pointAt(s) + Vector3.up * 12f;
			var light = go.AddComponent<Light>();
			light.range = 30f;
			light.color = Color.cyan;
		}
	}
}
```

To patch the game, put `[HarmonyPatch]` classes in your code and call `ctx.PatchAll()` in `Load`. Check that your map is the one
being raced first: `RunState.ActiveMap?.name == "MapKit_<id>"`.
