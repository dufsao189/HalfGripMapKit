using System.Collections.Generic;
using UnityEngine;

namespace HalfGripMapKit
{
	/// <summary>
	/// What a car drives on. Each road section, the ground and every painted patch of terrain has a surface, and its collider gets the
	/// game's own <see cref="HandlingModifier"/> with these values: grip (cornering and braking), rolling resistance (how much it drags),
	/// suspension offset, and whether the tyres sound off-road. The presets are the game's own maps' values (read from its scenes); ice
	/// is MapKit's. A map may change any of them (map.json "surfaces"). The same table is in editor/js/model.js.
	/// </summary>
	public sealed class Surface
	{
		public string Name;
		public float Grip = 1f;
		public float Resistance = 1f;
		public float Suspension = -0.1f;
		public bool Offroad;
		public Color Color = Color.gray;

		public static Dictionary<string, Surface> Presets()
		{
			return new Dictionary<string, Surface>
			{
				["asphalt"] = new Surface { Name = "asphalt", Grip = 1f, Resistance = 1f, Suspension = 0.1f, Offroad = false, Color = Hex("#333338") },
				["dirt"] = new Surface { Name = "dirt", Grip = 0.7f, Resistance = 2f, Suspension = 0.1f, Offroad = true, Color = Hex("#7a5c3e") },
				["grass"] = new Surface { Name = "grass", Grip = 0.8f, Resistance = 1.1f, Suspension = -0.02f, Offroad = true, Color = Hex("#4f7a35") },
				["snow"] = new Surface { Name = "snow", Grip = 0.7f, Resistance = 1f, Suspension = -0.12f, Offroad = true, Color = Hex("#e6edf2") },
				["hardpack"] = new Surface { Name = "hardpack", Grip = 0.9f, Resistance = 0.3f, Suspension = -0.1f, Offroad = true, Color = Hex("#a08a6a") },
				["ice"] = new Surface { Name = "ice", Grip = 0.45f, Resistance = 0.9f, Suspension = -0.1f, Offroad = false, Color = Hex("#bfe3f0") },
			};
		}

		/// <summary>Puts this surface's handling on a collider's object, so the game's cars feel it.</summary>
		public void Apply(GameObject go)
		{
			HandlingModifier h = go.AddComponent<HandlingModifier>();
			h.gripModifier = Grip;
			h.resistanceModifier = Resistance;
			h.suspensionOffset = Suspension;
			h.background = Offroad;
		}

		private static Color Hex(string html)
		{
			return ColorUtility.TryParseHtmlString(html, out Color c) ? c : Color.magenta;
		}
	}
}
