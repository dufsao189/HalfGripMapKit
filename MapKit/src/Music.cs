using System;
using System.IO;
using UnityEngine;
using UnityEngine.Networking;

namespace HalfGripMapKit
{
	/// <summary>
	/// A map's own race song (an .ogg in its folder), read in the background as soon as the map is found and handed to the game in place of
	/// its race song (<see cref="MusicPatch"/>): it plays on the game's music channel, follows the music slider, and Car Stereo picks it up.
	/// </summary>
	internal sealed class Music
	{
		private readonly string name;
		private UnityWebRequest request;
		private AudioClip clip;

		internal Music(MapData map, string path)
		{
			name = map.DisplayName;
			try
			{
				if (!File.Exists(path))
				{
					Mod.Log.LogWarning(name + ": its music " + path + " is not there, it plays the game's own");
					return;
				}
				AudioType type = path.EndsWith(".wav", StringComparison.OrdinalIgnoreCase) ? AudioType.WAV : AudioType.OGGVORBIS;
				request = UnityWebRequestMultimedia.GetAudioClip(new Uri(path).AbsoluteUri, type);
				if (request.downloadHandler is DownloadHandlerAudioClip handler)
				{
					handler.streamAudio = false;
					handler.compressed = true;
				}
				request.SendWebRequest();
			}
			catch (Exception e)
			{
				Mod.Log.LogWarning(name + ": could not start loading its music: " + e.Message);
				request = null;
			}
		}

		/// <summary>The song, once it has loaded; null until then, or if it could not be.</summary>
		internal AudioClip Clip
		{
			get
			{
				if (clip != null || request == null || !request.isDone)
				{
					return clip;
				}
				try
				{
					if (request.result == UnityWebRequest.Result.Success)
					{
						clip = DownloadHandlerAudioClip.GetContent(request);
						if (clip != null)
						{
							clip.name = name;
							clip.hideFlags = HideFlags.HideAndDontSave;
						}
					}
					else
					{
						Mod.Log.LogWarning(name + ": could not load its music: " + request.error);
					}
				}
				catch (Exception e)
				{
					Mod.Log.LogWarning(name + ": could not load its music: " + e.Message);
				}
				request.Dispose();
				request = null;
				return clip;
			}
		}
	}
}
