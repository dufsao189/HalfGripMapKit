using System.Collections;
using System.Collections.Generic;
using HarmonyLib;
using UnityEngine;

namespace HalfGripMapKit
{
	/// <summary>Calls the map script's race hooks: OnRaceStart when the lights go green, OnLap(lap) as the player starts each lap, OnFinish.</summary>
	internal sealed class RaceWatch : MonoBehaviour
	{
		public TrackManager Track;
		public Catalog.Entry Entry;
		private bool started;
		private bool finished;
		private int lap = -1;

		private void Update()
		{
			LapManager laps = Track != null ? Track.lapManager : null;
			if (laps == null || Entry == null)
			{
				return;
			}
			if (!started && laps.raceStarted)
			{
				started = true;
				Hooks.Call(Entry, "OnRaceStart");
			}
			if (!started)
			{
				return;
			}
			int now = laps.GetPlayerCurrentLap();
			if (now != lap)
			{
				lap = now;
				Hooks.Call(Entry, "OnLap", now);
			}
			if (!finished && laps.HasPlayerFinished())
			{
				finished = true;
				Hooks.Call(Entry, "OnFinish");
			}
		}
	}

	/// <summary>
	/// Puts a bot back on its path, 15 m on, when it has gained less than 6 m in 5 s (stuck on a prop, wedged against a wall) or has fallen
	/// below the map. Debug/Verbose logs where every bot is every 3 s.
	/// </summary>
	internal sealed class BotWatch : MonoBehaviour
	{
		private sealed class Progress
		{
			public Vector3 Anchor;
			public float Since;
			public int Index = -1;
		}

		public TrackManager Track;
		private readonly Dictionary<EnemyController, Progress> seen = new Dictionary<EnemyController, Progress>();
		private float nextCheck;
		private float nextLog;

		private void Update()
		{
			if (Track == null || Time.time < nextCheck)
			{
				return;
			}
			nextCheck = Time.time + 0.5f;
			bool racing = Track.lapManager != null && Track.lapManager.raceStarted;
			bool log = Mod.Verbose.Value && Time.time >= nextLog;
			if (log)
			{
				nextLog = Time.time + 3f;
			}
			foreach (EnemyController bot in Track.Enemies)
			{
				if (bot == null || bot.pathManager == null || bot.pathManager.sampledPoints.Count == 0)
				{
					continue;
				}
				PathManager p = bot.pathManager;
				Vector3 at = bot.transform.position;
				if (!seen.TryGetValue(bot, out Progress pr))
				{
					seen[bot] = pr = new Progress { Anchor = at, Since = Time.time };
				}
				if (log)
				{
					Rigidbody body = bot.GetComponent<Rigidbody>();
					Mod.Log.LogInfo("Bot " + bot.name + ": at " + at.ToString("F0") + ", " + (body != null ? body.linearVelocity.magnitude.ToString("0") : "?") + " u/s, road s " + MapScene.RoadS(at).ToString("0"));
				}
				if (!racing || !bot.alive || !bot.canMove)
				{
					pr.Anchor = at;
					pr.Since = Time.time;
					continue;
				}
				bool fell = at.y < MapScene.Floor;
				if (!fell && (at - pr.Anchor).sqrMagnitude > 36f)
				{
					pr.Anchor = at;
					pr.Since = Time.time;
					pr.Index = p.GetClosestPointIndex(at);
					continue;
				}
				if (fell || Time.time - pr.Since > 5f)
				{
					Rescue(bot, p, pr, fell ? "fell off the map" : "stuck");
				}
			}
		}

		private void Rescue(EnemyController bot, PathManager p, Progress pr, string why)
		{
			int count = p.sampledPoints.Count;
			int from = pr.Index >= 0 ? pr.Index : p.GetClosestPointIndex(pr.Anchor);
			float spacing = Mathf.Max(0.5f, p.trackLength / count);
			int index = (from + Mathf.CeilToInt(15f / spacing)) % count;
			// Never into the air of a jump: on past it.
			for (int i = 0; i < count / 4 && MapScene.InJump(MapScene.RoadS(p.sampledPoints[index])); i++)
			{
				index = (index + 1) % count;
			}
			Vector3 point = p.sampledPoints[index];
			Vector3 ground = point;
			int mask = ~(1 << LayerMask.NameToLayer("Enemy"));
			if (Physics.Raycast(point + Vector3.up * 4f, Vector3.down, out RaycastHit hit, 12f, mask, QueryTriggerInteraction.Ignore))
			{
				ground = hit.point;
			}
			Vector3 ahead = p.sampledPoints[(index + 1) % count] - p.sampledPoints[(index - 1 + count) % count];
			Quaternion rot = Quaternion.LookRotation(ahead.sqrMagnitude > 1e-4f ? ahead.normalized : bot.transform.forward, Vector3.up);
			Vector3 pos = ground + Vector3.up * 2f;
			Mod.Log.LogInfo("Bot " + bot.name + " " + why + " at " + bot.transform.position.ToString("F0") + ": put back at " + pos.ToString("F0"));
			bot.transform.SetPositionAndRotation(pos, rot);
			Rigidbody body = bot.GetComponent<Rigidbody>();
			if (body != null)
			{
				body.position = pos;
				body.rotation = rot;
				body.linearVelocity = Vector3.zero;
				body.angularVelocity = Vector3.zero;
			}
			Traverse t = Traverse.Create(bot);
			t.Field("reverseBalance").SetValue(0f);
			t.Field("stuckTimer").SetValue(0f);
			t.Field("lastSearchIndex").SetValue(-1);
			if (!t.Field("isCollisionDisabled").GetValue<bool>() && AccessTools.Method(typeof(EnemyController), "DisableCollisionsUntilClear")?.Invoke(bot, null) is IEnumerator clear)
			{
				bot.StartCoroutine(clear);
			}
			pr.Anchor = pos;
			pr.Since = Time.time;
			pr.Index = index;
		}
	}
}
