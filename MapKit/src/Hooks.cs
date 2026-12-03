using System;
using System.Collections.Generic;
using System.Linq;
using System.Reflection;

namespace HalfGripMapKit
{
	/// <summary>
	/// A map's own code. HalfGripTools compiles each mod on its own, against the game and itself only, so a map's src/*.cs cannot see
	/// MapKit's types: instead MapKit looks in the map's compiled assembly (<c>HalfGripMod.&lt;id&gt;</c>) for a class called
	/// <c>MapScript</c> and calls its static methods by name: OnBuild, OnRaceStart, OnLap, OnFinish, OnUnload (docs/SCRIPTING.md).
	/// A method may take fewer parameters than MapKit offers; it gets the first ones.
	/// </summary>
	internal static class Hooks
	{
		private static readonly Dictionary<string, Type> scripts = new Dictionary<string, Type>();

		private static Type Script(Catalog.Entry entry)
		{
			string id = entry.Data.Id;
			if (scripts.TryGetValue(id, out Type cached))
			{
				return cached;
			}
			Type found = null;
			string name = "HalfGripMod." + id;
			Assembly asm = AppDomain.CurrentDomain.GetAssemblies().LastOrDefault(a => a.GetName().Name == name);
			if (asm != null)
			{
				try
				{
					found = asm.GetTypes().FirstOrDefault(t => t.Name == "MapScript");
				}
				catch (ReflectionTypeLoadException e)
				{
					found = e.Types.FirstOrDefault(t => t != null && t.Name == "MapScript");
				}
				Mod.Log.LogInfo(entry.Data.DisplayName + ": " + (found != null ? "script " + found.FullName + " found" : "its code has no MapScript class"));
			}
			// Only remembered once the assembly is there: the map mod loads after MapKit.
			if (asm != null)
			{
				scripts[id] = found;
			}
			return found;
		}

		internal static void Call(Catalog.Entry entry, string hook, params object[] args)
		{
			Type t = Script(entry);
			if (t == null)
			{
				return;
			}
			MethodInfo m = t.GetMethods(BindingFlags.Static | BindingFlags.Public | BindingFlags.NonPublic).Where(x => x.Name == hook && x.GetParameters().Length <= args.Length).OrderByDescending(x => x.GetParameters().Length).FirstOrDefault();
			if (m == null)
			{
				return;
			}
			try
			{
				m.Invoke(null, args.Take(m.GetParameters().Length).ToArray());
			}
			catch (TargetInvocationException e)
			{
				Mod.Log.LogError(entry.Data.DisplayName + ": MapScript." + hook + " failed: " + e.InnerException);
			}
			catch (Exception e)
			{
				Mod.Log.LogError(entry.Data.DisplayName + ": MapScript." + hook + " could not be called: " + e.Message);
			}
		}
	}
}
