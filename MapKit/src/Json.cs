using System;
using System.Collections.Generic;
using System.Globalization;
using System.Text;
using UnityEngine;

namespace HalfGripMapKit
{
	/// <summary>
	/// A small JSON reader: objects become <c>Dictionary&lt;string, object&gt;</c>, arrays <c>List&lt;object&gt;</c>, numbers
	/// <c>double</c>. Plus the typed getters map.json is read with, which fall back to a default for anything missing or of the wrong type.
	/// </summary>
	public static class Json
	{
		public static object Parse(string text)
		{
			int i = 0;
			object value = Value(text, ref i);
			Skip(text, ref i);
			if (i < text.Length)
			{
				throw Error(text, i, "unexpected text after the end");
			}
			return value;
		}

		private static object Value(string s, ref int i)
		{
			Skip(s, ref i);
			if (i >= s.Length)
			{
				throw Error(s, i, "unexpected end");
			}
			char c = s[i];
			switch (c)
			{
				case '{':
					return Obj(s, ref i);
				case '[':
					return Arr(s, ref i);
				case '"':
					return Str(s, ref i);
				case 't':
					Word(s, ref i, "true");
					return true;
				case 'f':
					Word(s, ref i, "false");
					return false;
				case 'n':
					Word(s, ref i, "null");
					return null;
			}
			int start = i;
			while (i < s.Length && "+-0123456789.eE".IndexOf(s[i]) >= 0)
			{
				i++;
			}
			if (start == i || !double.TryParse(s.Substring(start, i - start), NumberStyles.Float, CultureInfo.InvariantCulture, out double d))
			{
				throw Error(s, start, "not a value");
			}
			return d;
		}

		private static Dictionary<string, object> Obj(string s, ref int i)
		{
			Dictionary<string, object> o = new Dictionary<string, object>();
			i++;
			Skip(s, ref i);
			if (i < s.Length && s[i] == '}')
			{
				i++;
				return o;
			}
			while (true)
			{
				Skip(s, ref i);
				if (i >= s.Length || s[i] != '"')
				{
					throw Error(s, i, "expected a key");
				}
				string key = Str(s, ref i);
				Skip(s, ref i);
				if (i >= s.Length || s[i] != ':')
				{
					throw Error(s, i, "expected ':'");
				}
				i++;
				o[key] = Value(s, ref i);
				Skip(s, ref i);
				if (i < s.Length && s[i] == ',')
				{
					i++;
					continue;
				}
				if (i < s.Length && s[i] == '}')
				{
					i++;
					return o;
				}
				throw Error(s, i, "expected ',' or '}'");
			}
		}

		private static List<object> Arr(string s, ref int i)
		{
			List<object> a = new List<object>();
			i++;
			Skip(s, ref i);
			if (i < s.Length && s[i] == ']')
			{
				i++;
				return a;
			}
			while (true)
			{
				a.Add(Value(s, ref i));
				Skip(s, ref i);
				if (i < s.Length && s[i] == ',')
				{
					i++;
					continue;
				}
				if (i < s.Length && s[i] == ']')
				{
					i++;
					return a;
				}
				throw Error(s, i, "expected ',' or ']'");
			}
		}

		private static string Str(string s, ref int i)
		{
			StringBuilder b = new StringBuilder();
			i++;
			while (i < s.Length)
			{
				char c = s[i++];
				if (c == '"')
				{
					return b.ToString();
				}
				if (c != '\\')
				{
					b.Append(c);
					continue;
				}
				if (i >= s.Length)
				{
					break;
				}
				char e = s[i++];
				switch (e)
				{
					case 'n': b.Append('\n'); break;
					case 't': b.Append('\t'); break;
					case 'r': b.Append('\r'); break;
					case 'b': b.Append('\b'); break;
					case 'f': b.Append('\f'); break;
					case 'u':
						if (i + 4 > s.Length)
						{
							throw Error(s, i, "bad \\u escape");
						}
						b.Append((char)int.Parse(s.Substring(i, 4), NumberStyles.HexNumber, CultureInfo.InvariantCulture));
						i += 4;
						break;
					default: b.Append(e); break;
				}
			}
			throw Error(s, i, "unterminated string");
		}

		private static void Word(string s, ref int i, string word)
		{
			if (string.CompareOrdinal(s, i, word, 0, word.Length) != 0)
			{
				throw Error(s, i, "not a value");
			}
			i += word.Length;
		}

		private static void Skip(string s, ref int i)
		{
			while (i < s.Length && char.IsWhiteSpace(s[i]))
			{
				i++;
			}
		}

		private static FormatException Error(string s, int i, string what)
		{
			int line = 1;
			for (int k = 0; k < i && k < s.Length; k++)
			{
				if (s[k] == '\n')
				{
					line++;
				}
			}
			return new FormatException("JSON line " + line + ": " + what);
		}

		// ---- typed getters ---------------------------------------------------------------------------------------

		public static Dictionary<string, object> Obj(Dictionary<string, object> o, string key)
		{
			return o != null && o.TryGetValue(key, out object v) && v is Dictionary<string, object> d ? d : new Dictionary<string, object>();
		}

		public static List<object> List(Dictionary<string, object> o, string key)
		{
			return o != null && o.TryGetValue(key, out object v) && v is List<object> l ? l : new List<object>();
		}

		public static bool Has(Dictionary<string, object> o, string key)
		{
			return o != null && o.TryGetValue(key, out object v) && v != null;
		}

		public static float Num(Dictionary<string, object> o, string key, float fallback)
		{
			return o != null && o.TryGetValue(key, out object v) && v is double d && !double.IsNaN(d) && !double.IsInfinity(d) ? (float)d : fallback;
		}

		public static int Int(Dictionary<string, object> o, string key, int fallback)
		{
			return o != null && o.TryGetValue(key, out object v) && v is double d ? (int)Math.Round(d) : fallback;
		}

		public static bool Bool(Dictionary<string, object> o, string key, bool fallback)
		{
			return o != null && o.TryGetValue(key, out object v) && v is bool b ? b : fallback;
		}

		public static string Str(Dictionary<string, object> o, string key, string fallback)
		{
			return o != null && o.TryGetValue(key, out object v) && v is string s ? s : fallback;
		}

		public static Vector3 Vec(Dictionary<string, object> o, string key, Vector3 fallback)
		{
			if (o == null || !o.TryGetValue(key, out object v) || !(v is List<object> l) || l.Count < 3)
			{
				return fallback;
			}
			return new Vector3(N(l[0], fallback.x), N(l[1], fallback.y), N(l[2], fallback.z));
		}

		public static Vector2 Vec2(Dictionary<string, object> o, string key, Vector2 fallback)
		{
			if (o == null || !o.TryGetValue(key, out object v) || !(v is List<object> l) || l.Count < 2)
			{
				return fallback;
			}
			return new Vector2(N(l[0], fallback.x), N(l[1], fallback.y));
		}

		/// <summary>"#rrggbb" or "#rrggbbaa".</summary>
		public static Color Color(Dictionary<string, object> o, string key, Color fallback)
		{
			string s = Str(o, key, null);
			return s != null && ColorUtility.TryParseHtmlString(s.StartsWith("#") ? s : "#" + s, out Color c) ? c : fallback;
		}

		private static float N(object v, float fallback)
		{
			return v is double d ? (float)d : fallback;
		}
	}
}
