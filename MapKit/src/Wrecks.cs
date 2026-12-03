using System;
using System.Collections.Generic;
using UnityEngine;

namespace HalfGripMapKit
{
	/// <summary>
	/// The abandoned cars: every model the AI races in (and the dev cars), in random paint, wearing the game's own destroyed look, the
	/// one a rival gets when it is wrecked on track: burnt through (<c>_Scorch</c>), filthy (<c>_Grime</c>), dented all over and the glass
	/// gone. That look lives in the car shader's properties, so each wreck sets them on its renderers with a property block: the cars share
	/// the game's meshes and materials, nothing is copied. Some stand on blocks with their wheels gone. One box collider each, no body.
	/// </summary>
	internal static class Wrecks
	{
		private sealed class Part
		{
			public Mesh Mesh;
			public Material[] Materials;
			public Matrix4x4 ToCar;   // the part's space to the car's (+Z forward)
			public bool Wheel;
			public bool Damageable;   // uses the car shader that draws dents, grime and char
		}

		private sealed class Model
		{
			public string Name;
			public readonly List<Part> Parts = new List<Part>();
			public Bounds Bounds;
			public float BodyBottom = float.MaxValue;
			public bool Wheels;
		}

		private const int MaxMarks = 12;
		private static readonly int DmgPos = Shader.PropertyToID("_DmgPos");
		private static readonly int DmgDir = Shader.PropertyToID("_DmgDir");
		private static readonly int DmgInfo = Shader.PropertyToID("_DmgInfo");
		private static readonly int DmgCount = Shader.PropertyToID("_DmgCount");
		private static readonly int Grime = Shader.PropertyToID("_Grime");
		private static readonly int Scorch = Shader.PropertyToID("_Scorch");
		private static readonly int Accent = Shader.PropertyToID("_AccentColor");
		private static readonly int Entire = Shader.PropertyToID("_EntireColor");
		private static readonly int Tertiary = Shader.PropertyToID("_TertiaryColor");
		private static readonly int BaseColor = Shader.PropertyToID("_BaseColor");
		private static readonly int LegacyColor = Shader.PropertyToID("_Color");

		public static int Build(TrackManager tm, List<WreckSpot> spots, Transform parent, int layer, Func<Color, Material> fallback)
		{
			GameObject holder = new GameObject("Wrecks");
			holder.transform.SetParent(parent, false);
			List<Model> models = Models(tm);
			if (models.Count == 0)
			{
				Mod.Log.LogWarning("Could not copy any car model; the wrecks are plain boxes.");
				return Boxes(spots, holder.transform, layer, fallback);
			}

			Batch blocks = new Batch("wreck blocks", Pal.ConcreteDark);
			MaterialPropertyBlock mpb = new MaterialPropertyBlock();
			Vector4[] pos = new Vector4[MaxMarks];
			Vector4[] dir = new Vector4[MaxMarks];
			Vector4[] info = new Vector4[MaxMarks];
			Vector3[] markAt = new Vector3[MaxMarks];
			Vector3[] markInto = new Vector3[MaxMarks];
			float[] markStrength = new float[MaxMarks];
			float[] markSeed = new float[MaxMarks];
			int[] used = new int[models.Count];

			foreach (WreckSpot spot in spots)
			{
				System.Random rng = new System.Random(spot.Seed);
				float R(float a, float b) => a + (float)rng.NextDouble() * (b - a);
				int pick = rng.Next(models.Count);
				Model model = models[pick];
				used[pick]++;
				Bounds bounds = model.Bounds;

				// On blocks: the wheels are gone and the body rests on four concrete blocks. Otherwise sat on its flat tyres.
				bool onBlocks = model.Wheels && rng.NextDouble() < 0.3;
				float lift = onBlocks ? 0.55f - model.BodyBottom : 0.08f - bounds.min.y;
				lift += Mathf.Abs(Mathf.Sin(spot.Roll * Mathf.Deg2Rad)) * bounds.extents.x;
				GameObject go = new GameObject("Wreck " + model.Name) { layer = layer };
				go.transform.SetParent(holder.transform, false);
				Quaternion rot = Quaternion.Euler(0f, spot.Yaw, spot.Roll);
				go.transform.SetPositionAndRotation(spot.Pos + Vector3.up * lift, rot);
				if (onBlocks)
				{
					foreach (float sx in new[] { -1f, 1f })
					{
						foreach (float sz in new[] { -1f, 1f })
						{
							Vector3 at = new Vector3(bounds.center.x + sx * bounds.extents.x * 0.6f, model.BodyBottom - 0.28f, bounds.center.z + sz * bounds.extents.z * 0.6f);
							blocks.Box(go.transform.TransformPoint(at), new Vector3(0.7f, 0.6f, 0.7f), rot);
						}
					}
				}

				// Its old paint, faded, and how it died: char, grime and dents as the game gives a wrecked rival.
				Color Paint() => Color.HSVToRGB(R(0f, 1f), R(0.2f, 0.75f), R(0.25f, 0.75f));
				Color c1 = Paint();
				Color c2 = Paint();
				Color c3 = Paint();
				float scorch = rng.NextDouble() < 0.7 ? 1f : R(0.45f, 0.9f);
				float grime = R(0.6f, 0.85f);
				int marks = rng.Next(5, 10);
				for (int i = 0; i < marks; i++)
				{
					Vector3 d = new Vector3(R(-1f, 1f), R(-1f, 1f), R(-1f, 1f));
					d.y = Mathf.Abs(d.y) * 0.5f;
					d = d.sqrMagnitude > 1e-4f ? d.normalized : Vector3.forward;
					markAt[i] = bounds.center + Vector3.Scale(d, bounds.extents);
					markInto[i] = -d;
					markStrength[i] = R(0.6f, 1f);
					markSeed[i] = R(0f, 64f);
				}

				foreach (Part part in model.Parts)
				{
					if (part.Wheel && onBlocks)
					{
						continue;
					}
					GameObject child = new GameObject(part.Mesh.name) { layer = layer };
					child.transform.SetParent(go.transform, false);
					child.transform.localPosition = part.ToCar.GetColumn(3);
					child.transform.localRotation = part.ToCar.rotation;
					child.transform.localScale = part.ToCar.lossyScale;
					child.AddComponent<MeshFilter>().sharedMesh = part.Mesh;
					MeshRenderer renderer = child.AddComponent<MeshRenderer>();
					renderer.sharedMaterials = part.Materials;

					mpb.Clear();
					if (part.Damageable)
					{
						Matrix4x4 toPart = part.ToCar.inverse;
						Vector3 s = part.ToCar.lossyScale;
						float scale = Mathf.Max((Mathf.Abs(s.x) + Mathf.Abs(s.y) + Mathf.Abs(s.z)) / 3f, 0.0001f);
						for (int i = 0; i < MaxMarks; i++)
						{
							if (i >= marks)
							{
								pos[i] = dir[i] = info[i] = Vector4.zero;
								continue;
							}
							Vector3 p = toPart.MultiplyPoint3x4(markAt[i]);
							Vector3 n = toPart.MultiplyVector(markInto[i]).normalized;
							float st = markStrength[i];
							pos[i] = new Vector4(p.x, p.y, p.z, Mathf.Lerp(0.8f, 1.4f, st) / scale);
							dir[i] = new Vector4(n.x, n.y, n.z, 0.3f * st / scale);
							info[i] = new Vector4((float)DamageMarkKind.Impact, 0f, markSeed[i], st);
						}
						mpb.SetVectorArray(DmgPos, pos);
						mpb.SetVectorArray(DmgDir, dir);
						mpb.SetVectorArray(DmgInfo, info);
						mpb.SetFloat(DmgCount, marks);
						mpb.SetFloat(Grime, grime);
						mpb.SetFloat(Scorch, scorch);
						mpb.SetColor(Accent, c1);
						mpb.SetColor(Entire, c2);
						mpb.SetColor(Tertiary, c3);
					}
					else
					{
						// Tyres, lights, trim: burnt dark.
						Color burnt = new Color(0.16f, 0.14f, 0.13f);
						mpb.SetColor(BaseColor, burnt);
						mpb.SetColor(LegacyColor, burnt);
					}
					renderer.SetPropertyBlock(mpb);
				}
				BoxCollider box = go.AddComponent<BoxCollider>();
				box.center = bounds.center;
				box.size = new Vector3(bounds.size.x * 0.92f, bounds.size.y, bounds.size.z * 0.95f);
			}
			if (blocks.Count > 0)
			{
				GameObject go = new GameObject("wreck blocks") { layer = layer };
				go.transform.SetParent(holder.transform, false);
				go.AddComponent<MeshFilter>().sharedMesh = blocks.ToMesh();
				go.AddComponent<MeshRenderer>().sharedMaterial = fallback(Pal.ConcreteDark);
			}
			List<string> counts = new List<string>();
			for (int i = 0; i < models.Count; i++)
			{
				counts.Add(models[i].Name + " x" + used[i]);
			}
			Mod.Log.LogInfo("Wrecks: " + spots.Count + " burnt-out cars from " + models.Count + " models (" + string.Join(", ", counts) + ")");
			return spots.Count;
		}

		/// <summary>Every model of the AI's car, the dev cars' models, and the player's car if those cannot be read.</summary>
		private static List<Model> Models(TrackManager tm)
		{
			List<Model> models = new List<Model>();
			HashSet<Mesh> seen = new HashSet<Mesh>();
			void AddCar(GameObject car, bool allModels)
			{
				if (car == null)
				{
					return;
				}
				CarSkinController skin = car.GetComponentInChildren<CarSkinController>(true);
				HashSet<Renderer> glass = new HashSet<Renderer>();
				if (skin != null && skin.windshields != null)
				{
					foreach (MeshRenderer w in skin.windshields)
					{
						if (w != null)
						{
							glass.Add(w);
						}
					}
				}
				if (skin == null || skin.carModels == null || skin.carModels.Length == 0)
				{
					Keep(Capture(car.name, car.transform, car.transform, car.GetComponentsInChildren<MeshRenderer>(true), glass));
					return;
				}
				int only = !allModels && skin.carSkin != null ? Mathf.Clamp(skin.carSkin.skinIndex, 0, skin.carModels.Length - 1) : -1;
				for (int i = 0; i < skin.carModels.Length; i++)
				{
					GameObject m = skin.carModels[i];
					if (m == null || (only >= 0 && i != only))
					{
						continue;
					}
					List<MeshRenderer> renderers = new List<MeshRenderer>(m.GetComponentsInChildren<MeshRenderer>(true));
					foreach (MeshRenderer[] extra in new[] { skin.carMeshRenderers, skin.hoodsRenderers })
					{
						if (extra != null && i < extra.Length && extra[i] != null && !renderers.Contains(extra[i]))
						{
							renderers.Add(extra[i]);
						}
					}
					Keep(Capture(car.name + " " + m.name, car.transform, m.transform, renderers, glass));
				}
			}
			void Keep(Model m)
			{
				// The same model reached twice (a dev car built on the AI car's body): keep the first.
				if (m == null || m.Parts.Count == 0 || m.Parts.TrueForAll(p => seen.Contains(p.Mesh)))
				{
					return;
				}
				m.Parts.ForEach(p => seen.Add(p.Mesh));
				models.Add(m);
			}

			try
			{
				AddCar(tm != null ? tm.enemyCarPrefab : null, true);
				if (RunConfig.Instance != null && RunConfig.Instance.devCars != null)
				{
					foreach (GameObject dev in RunConfig.Instance.devCars)
					{
						AddCar(dev, false);
					}
				}
			}
			catch (Exception e)
			{
				Mod.Log.LogWarning("Reading the AI car models failed: " + e.Message);
			}
			if (models.Count == 0 && tm != null && tm.playerCarController != null)
			{
				AddCar(tm.playerCarController.gameObject, false);
			}
			return models;
		}

		/// <summary>One model's visible meshes, in the car's own space. Glass is left out: a wrecked car's windows are smashed.</summary>
		private static Model Capture(string name, Transform car, Transform model, IEnumerable<MeshRenderer> renderers, HashSet<Renderer> glass)
		{
			Model result = new Model { Name = name };
			int interior = LayerMask.NameToLayer("carInterior");
			Matrix4x4 toCar = car.worldToLocalMatrix;
			bool any = false;
			foreach (MeshRenderer r in renderers)
			{
				if (r == null || !r.enabled || r.gameObject.layer == interior || glass.Contains(r) || Hidden(r.transform, model))
				{
					continue;
				}
				string lower = r.name.ToLowerInvariant();
				if (lower.Contains("glass") || lower.Contains("window") || lower.Contains("windshield") || lower.Contains("windscreen"))
				{
					continue;
				}
				MeshFilter f = r.GetComponent<MeshFilter>();
				if (f == null || f.sharedMesh == null || f.sharedMesh.bounds.size.magnitude > 40f)
				{
					continue;
				}
				Matrix4x4 m = toCar * r.transform.localToWorldMatrix;
				string path = lower + " " + (r.transform.parent != null ? r.transform.parent.name.ToLowerInvariant() : "");
				bool wheel = path.Contains("wheel") || path.Contains("tire") || path.Contains("tyre");
				bool damageable = Array.Exists(r.sharedMaterials, mat => mat != null && mat.HasProperty(DmgCount));
				result.Parts.Add(new Part { Mesh = f.sharedMesh, Materials = r.sharedMaterials, ToCar = m, Wheel = wheel, Damageable = damageable });
				result.Wheels |= wheel;
				Bounds mb = f.sharedMesh.bounds;
				for (int i = 0; i < 8; i++)
				{
					Vector3 corner = mb.center + Vector3.Scale(mb.extents, new Vector3((i & 1) == 0 ? -1 : 1, (i & 2) == 0 ? -1 : 1, (i & 4) == 0 ? -1 : 1));
					Vector3 p = m.MultiplyPoint3x4(corner);
					if (!wheel)
					{
						result.BodyBottom = Mathf.Min(result.BodyBottom, p.y);
					}
					if (!any)
					{
						result.Bounds = new Bounds(p, Vector3.zero);
						any = true;
					}
					else
					{
						result.Bounds.Encapsulate(p);
					}
				}
			}
			if (result.BodyBottom == float.MaxValue)
			{
				result.BodyBottom = result.Bounds.min.y;
			}
			// Something that is not a car (a stray effect mesh, a shadow card): not worth a parking space.
			Vector3 size = result.Bounds.size;
			if (size.z < 2f || size.z > 25f || size.x > 12f)
			{
				return null;
			}
			return result;
		}

		/// <summary>Switched off somewhere between the renderer and its model's root (the model itself may be off in the prefab).</summary>
		private static bool Hidden(Transform t, Transform model)
		{
			for (Transform x = t; x != null && x != model; x = x.parent)
			{
				if (!x.gameObject.activeSelf)
				{
					return true;
				}
			}
			return false;
		}

		private static int Boxes(List<WreckSpot> spots, Transform holder, int layer, Func<Color, Material> material)
		{
			Batch body = new Batch("wreck body", new Color(0.30f, 0.20f, 0.14f));
			Batch cabin = new Batch("wreck cabin", new Color(0.16f, 0.14f, 0.13f));
			foreach (WreckSpot spot in spots)
			{
				Quaternion q = Quaternion.Euler(0f, spot.Yaw, spot.Roll);
				body.Box(spot.Pos + q * new Vector3(0f, 0.9f, 0f), new Vector3(3.6f, 1.5f, 9.2f), q);
				cabin.Box(spot.Pos + q * new Vector3(0f, 2.2f, -0.6f), new Vector3(3.2f, 1.2f, 4.4f), q);
			}
			foreach (Batch batch in new[] { body, cabin })
			{
				GameObject go = new GameObject(batch.Name) { layer = layer };
				go.transform.SetParent(holder, false);
				Mesh mesh = batch.ToMesh();
				go.AddComponent<MeshFilter>().sharedMesh = mesh;
				go.AddComponent<MeshRenderer>().sharedMaterial = material(batch.Color);
				go.AddComponent<MeshCollider>().sharedMesh = mesh;
			}
			return spots.Count;
		}
	}
}
