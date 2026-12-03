using HarmonyLib;
using UnityEngine;

namespace HalfGripMapKit
{
	/// <summary>A MapKit map has its own track index; the scene to load is its host's.</summary>
	[HarmonyPatch(typeof(MenuManager), "TrackIndex")]
	internal static class TrackIndexPatch
	{
		private static bool Prefix(ref int __result)
		{
			if (RunState.Active && RunState.HasSelection && Catalog.Find(RunState.Selected.map) is Catalog.Entry e)
			{
				__result = e.HostTrack;
				return false;
			}
			return true;
		}
	}

	/// <summary>TestMode: whatever node the player picked, the race is on the test map.</summary>
	[HarmonyPatch(typeof(RunState), nameof(RunState.BeginRace))]
	internal static class TestModePatch
	{
		private static void Prefix()
		{
			if (Mod.TestMap() is Catalog.Entry e && RunState.HasSelection && !RunState.Over)
			{
				RunState.Selected.map = e.Definition;
				RunState.Selected.variant = TrackVariant.Normal;
			}
		}
	}

	/// <summary>TestMode: a new run's whole map is the test map, with time limits that fit its length.</summary>
	[HarmonyPatch(typeof(RunMap), nameof(RunMap.Generate))]
	internal static class TestModeMapPatch
	{
		private static void Postfix(RunConfig config, RunMap __result)
		{
			if (!(Mod.TestMap() is Catalog.Entry e) || __result == null || config == null)
			{
				return;
			}
			int columns = Mathf.Max(1, __result.columns.Count);
			foreach (RunNode node in __result.nodes)
			{
				node.map = e.Definition;
				node.variant = TrackVariant.Normal;
				node.unknownMap = false;
				if (node.objective.kind == ObjectiveKind.Time)
				{
					float limit = e.Definition.TimeLimit(Mathf.Min(2, node.column * 3 / columns));
					node.objective.amount = limit > 0f ? Mathf.CeilToInt(limit * config.timeLimitMargin) : 0;
				}
			}
			Mod.Log.LogInfo("TestMode: every node of the new run map is " + e.Data.DisplayName);
		}
	}

	/// <summary>
	/// The game finds where a car is on the track by the nearest sample of the track line. With bridges and stacked roads, heights count
	/// <c>ai.heightWeight</c> times over, so lap, position, AI and reset checks stay on the car's own level.
	/// </summary>
	/// <remarks>
	/// A postfix at the lowest priority, so it has the last word: other map mods (Highway) patch this method with a prefix that sets the
	/// result whenever their map is not loaded.
	/// </remarks>
	[HarmonyPatch(typeof(PathManager), nameof(PathManager.GetClosestPointIndex), new[] { typeof(Vector3) })]
	internal static class ClosestPointPatch
	{
		[HarmonyPriority(Priority.Last)]
		private static void Postfix(PathManager __instance, Vector3 position, ref int __result)
		{
			if (MapScene.TryClosest(__instance, position, out int index))
			{
				__result = index;
			}
		}
	}

	/// <summary>The game spawns the AI facing its host map's start direction; on a MapKit map they face down the road from the start line.</summary>
	[HarmonyPatch(typeof(TrackManager), "LayoutHeading")]
	internal static class GridHeadingPatch
	{
		private static bool Prefix(ref Quaternion __result)
		{
			if (!MapScene.Loaded)
			{
				return true;
			}
			__result = MapScene.GridHeading;
			return false;
		}
	}

	/// <summary>Random drops (ramps, boxes) never land in a jump zone or on the grid.</summary>
	[HarmonyPatch(typeof(TrackScatter), "TryPlace")]
	internal static class ScatterPatch
	{
		private static void Postfix(ref bool __result, Vector3 position)
		{
			if (__result && MapScene.NoDrops(position))
			{
				__result = false;
			}
		}
	}

	[HarmonyPatch(typeof(TrackManager), "Start")]
	internal static class BotSpawnPatch
	{
		private static void Postfix(TrackManager __instance)
		{
			if (!MapScene.Loaded)
			{
				return;
			}
			foreach (EnemyController bot in __instance.Enemies)
			{
				MapScene.FixBot(bot);
			}
		}
	}

	/// <summary>The game spawns bots at a fixed height: on a raised grid they would start under the road.</summary>
	[HarmonyPatch(typeof(TrackManager), "SpawnEnemies")]
	internal static class GridSpawnPatch
	{
		private static void Postfix(TrackManager __instance)
		{
			MapScene.PlaceBots(__instance);
		}
	}

	[HarmonyPatch(typeof(TrackManager), nameof(TrackManager.SpawnLateEnemy))]
	internal static class LateBotPatch
	{
		private static void Postfix(EnemyController __result)
		{
			MapScene.FixBot(__result);
		}
	}

	/// <summary>A map with its own song plays it in place of the game's race song.</summary>
	[HarmonyPatch(typeof(TrackManager), "PickRaceSong")]
	internal static class MusicPatch
	{
		private static void Postfix(ref AudioClip __result)
		{
			if (Mod.PlayMusic.Value && MapScene.Active?.Music?.Clip is AudioClip clip)
			{
				__result = clip;
			}
		}
	}
}
