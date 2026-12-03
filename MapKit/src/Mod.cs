using BepInEx.Configuration;
using BepInEx.Logging;
using HalfGripTools;

namespace HalfGripMapKit
{
	/// <summary>
	/// Half Grip MapKit: plays maps made with the MapKit editor. A map is a small mod of its own (mod.json + map.json, and optionally
	/// src/*.cs) in HalfGripMods; MapKit finds them, puts them on the run map, and builds each from its map.json when its race loads,
	/// inside the host map's scene (Stadium by default).
	/// </summary>
	public class Mod : HalfGripMod
	{
		internal static ManualLogSource Log;
		internal static ModContext Ctx;

		internal static ConfigEntry<string> TestMode;
		internal static ConfigEntry<bool> PlayMusic;
		internal static ConfigEntry<bool> ShowPath;
		internal static ConfigEntry<bool> Verbose;

		public override void Load(ModContext ctx)
		{
			Log = ctx.Log;
			Ctx = ctx;
			TestMode = ctx.Config.Bind("Testing", "TestMode", "", "A map's id (its folder's mod.json \"id\"): every race you start is on that map, whatever the run map says. Empty for normal runs.");
			PlayMusic = ctx.Config.Bind("Audio", "Music", true, "Play a map's own song, if it has one, instead of the game's race songs.");
			ShowPath = ctx.Config.Bind("Debug", "ShowPath", false, "Draw the track lines the AI and the lap counter follow.");
			Verbose = ctx.Config.Bind("Debug", "Verbose", false, "Log every AI car's position and speed every 3 seconds. (Stuck AI cars being put back are always logged.)");

			Catalog.Scan();
			Catalog.Ensure();
			ctx.OnSceneLoaded(scene =>
			{
				Catalog.Ensure();
				MapScene.OnSceneLoaded(scene);
			});
			ctx.OnUnload(Catalog.Remove);
			ctx.PatchAll();
		}

		public override void Unload()
		{
			MapScene.Unload();
		}

		/// <summary>The map TestMode names, if it names one that is installed.</summary>
		internal static Catalog.Entry TestMap()
		{
			string id = TestMode.Value?.Trim();
			if (string.IsNullOrEmpty(id))
			{
				return null;
			}
			Catalog.Entry e = Catalog.FindId(id);
			return e?.Definition != null ? e : null;
		}
	}
}
