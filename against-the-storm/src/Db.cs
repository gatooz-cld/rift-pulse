using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Reflection;

namespace StormAdvisor
{
    public class NeedInfo { public string Good; public int Bonus; public string Service; }
    public class RaceInfo { public string Name, Label; public List<NeedInfo> Needs = new List<NeedInfo>(); public string[] Tags; }
    public class RecipeInfo { public string Building, Good; public int Grade; public List<string[]> Slots = new List<string[]>(); }
    public class BuildingInfo { public string Name, English, Kind; public string[] Tags, Services; public List<RecipeInfo> Recipes = new List<RecipeInfo>(); }
    public class EffectInfo { public string Name, English; public int Base; public string[] Conds; }

    /// <summary>Données statiques du jeu (version 1.9.3R), embarquées dans la DLL.</summary>
    public static class Db
    {
        public static readonly Dictionary<string, RaceInfo> Races = new Dictionary<string, RaceInfo>();
        public static readonly Dictionary<string, BuildingInfo> Buildings = new Dictionary<string, BuildingInfo>();
        public static readonly Dictionary<string, EffectInfo> Effects = new Dictionary<string, EffectInfo>();
        public static readonly HashSet<string> Goods = new HashSet<string>();
        /// <summary>Notes imposées par le joueur (fichier notes-perso.txt) : nom -> 0..100.</summary>
        public static readonly Dictionary<string, int> Overrides = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase);

        static Db()
        {
            foreach (var c in Rows("races.tsv"))
            {
                var r = new RaceInfo { Name = c[0], Label = c[1], Tags = Split(c[3], ',') };
                foreach (var n in Split(c[2], ';'))
                {
                    var eq = n.LastIndexOf('=');
                    var right = n.Substring(eq + 1).Split(':');
                    r.Needs.Add(new NeedInfo { Good = n.Substring(0, eq), Bonus = int.Parse(right[0], CultureInfo.InvariantCulture), Service = right.Length > 1 ? right[1] : null });
                }
                Races[r.Name] = r;
            }
            foreach (var c in Rows("buildings.tsv"))
                Buildings[c[0]] = new BuildingInfo { Name = c[0], English = c[1], Kind = c[2], Tags = Split(c[3], ','), Services = Split(c[4], ',') };
            foreach (var c in Rows("recipes.tsv"))
            {
                var r = new RecipeInfo { Building = c[0], Good = c[1], Grade = int.Parse(c[2], CultureInfo.InvariantCulture) };
                foreach (var s in Split(c[3], ';')) r.Slots.Add(Split(s, ','));
                Buildings[c[0]].Recipes.Add(r);
                Goods.Add(r.Good);
                foreach (var g in r.Slots.SelectMany(x => x)) Goods.Add(g);
            }
            Goods.Add("[Valuable] Amber"); Goods.Add("[Valuable] Ancient Tablet"); Goods.Add("[Mat Raw] Wood"); Goods.Add("[Mat Processed] Parts");
            foreach (var c in Rows("effects.tsv"))
                Effects[c[0]] = new EffectInfo { Name = c[0], Base = int.Parse(c[1], CultureInfo.InvariantCulture), Conds = Split(c[2], '|'), English = c[3] };
        }

        static string[] Split(string s, char sep) { return s.Split(new[] { sep }, StringSplitOptions.RemoveEmptyEntries); }

        static IEnumerable<string[]> Rows(string file)
        {
            var asm = typeof(Db).Assembly;
            var res = asm.GetManifestResourceNames().First(n => n.EndsWith(file, StringComparison.Ordinal));
            using (var rd = new StreamReader(asm.GetManifestResourceStream(res)))
            {
                string line;
                while ((line = rd.ReadLine()) != null)
                {
                    if (line.Length == 0 || line[0] == '#') continue;
                    var c = line.Split('\t');
                    if (c.Length < 5) Array.Resize(ref c, 5);
                    for (int i = 0; i < c.Length; i++) c[i] = c[i] ?? "";
                    yield return c;
                }
            }
        }

        /// <summary>Lit « nom = S » ou « nom = 85 ».</summary>
        public static void LoadOverrides(IEnumerable<string> lines)
        {
            Overrides.Clear();
            foreach (var raw in lines)
            {
                var l = raw.Trim();
                int eq = l.LastIndexOf('=');
                if (l.StartsWith("#") || eq <= 0) continue;
                var k = l.Substring(0, eq).Trim();
                var v = l.Substring(eq + 1).Trim().ToUpperInvariant();
                int n;
                if (v.Length == 1 && "SABCDE".IndexOf(v[0]) >= 0) n = new[] { 92, 77, 62, 47, 32, 12 }["SABCDE".IndexOf(v[0])];
                else if (!int.TryParse(v, out n)) continue;
                Overrides[k] = Math.Max(0, Math.Min(100, n));
            }
        }
    }
}
