using System;
using System.Collections;
using System.Collections.Generic;
using System.Linq;
using System.Reflection;
using System.Text.RegularExpressions;

namespace StormAdvisor
{
    public enum Kind { Cornerstone, Blueprint, Order, Newcomers }

    /// <summary>Lit l'état de la partie dans les services du jeu.</summary>
    public class GameReader
    {
        static readonly string[] Hubs = { "GameMB", "Serviceable", "SO", "MB", "GameServices" };
        Dictionary<string, object> effects, buildings, goods, orders, races;
        public readonly List<string> Notes = new List<string>();

        public object Svc(string name)
        {
            foreach (var h in Hubs) { var t = Refl.FindType(h); if (t == null) continue; var v = Refl.GetStatic(t, name); if (v != null) return v; }
            return null;
        }
        public object Settings { get { return Svc("Settings"); } }

        public bool InGame
        {
            get
            {
                var t = Refl.FindType("GameMB"); if (t == null) return false;
                var v = Refl.GetStatic(t, "IsGameActive");
                return v is bool ? (bool)v : Svc("StateService") != null;
            }
        }

        static Dictionary<string, object> Index(object list)
        {
            var d = new Dictionary<string, object>();
            foreach (var m in Refl.Items(list)) { var n = Refl.NameOf(m); if (n != null) d[n] = m; }
            return d;
        }
        // Un index vide n'est pas mémorisé : les réglages peuvent ne pas être encore chargés.
        Dictionary<string, object> Cached(ref Dictionary<string, object> d, params string[] names)
        {
            if (d != null) return d;
            var x = Index(Refl.Get(Settings, names));
            if (x.Count > 0) d = x;
            return x;
        }
        public Dictionary<string, object> Effects { get { return Cached(ref effects, "effects", "Effects"); } }
        public Dictionary<string, object> Buildings { get { return Cached(ref buildings, "Buildings", "buildings"); } }
        public Dictionary<string, object> Goods { get { return Cached(ref goods, "Goods", "goods"); } }
        public Dictionary<string, object> Orders { get { return Cached(ref orders, "orders", "Orders"); } }
        public Dictionary<string, object> Races { get { return Cached(ref races, "Races", "races"); } }

        public object Model(string name)
        {
            object m;
            if (Effects.TryGetValue(name, out m) || Buildings.TryGetValue(name, out m) || Goods.TryGetValue(name, out m) || Orders.TryGetValue(name, out m) || Races.TryGetValue(name, out m)) return m;
            return null;
        }

        readonly Dictionary<string, string> labels = new Dictionary<string, string>();
        public void ClearLabels() { labels.Clear(); }   // la langue a pu changer
        public string Label(string name)
        {
            string s; if (labels.TryGetValue(name, out s)) return s;
            var m = Model(name);
            BuildingInfo b;
            s = m != null ? Refl.Display(m) : Db.Buildings.TryGetValue(name, out b) ? b.English : Regex.Replace(name, @"^\[[^\]]*\]\s*", "");
            return labels[name] = s;
        }

        // ------------------------------------------------------------------ Contexte
        public Ctx ReadContext()
        {
            Notes.Clear();
            var c = new Ctx { Label = Label };
            var state = Svc("StateService");
            var bs = Svc("BuildingsService");

            var list = Refl.Get(bs, "Buildings", "buildings");
            foreach (var b in Refl.Items(list))
            {
                var n = BuildingName(b); if (n == null || n.Contains("Ruined")) continue;   // ruines de clairière
                int k; c.Built.TryGetValue(n, out k); c.Built[n] = k + 1;
            }
            c.BuildingsKnown = c.Built.Count > 0;
            Notes.Add("Bâtiments construits : " + (c.BuildingsKnown ? string.Join(", ", c.Built.Select(x => x.Key + "×" + x.Value).ToArray()) : "NON LUS"));

            // Plans obtenus : on ne lit que les listes de noms de l'état « Content ».
            var content = Refl.Get(state, "Content", "content");
            if (content != null)
                foreach (var f in Refl.Fields(content.GetType()))
                    if (Regex.IsMatch(f.Name, "building|blueprint", RegexOptions.IgnoreCase) && !Regex.IsMatch(f.Name, "lock(ed)?B|removed|blocked", RegexOptions.IgnoreCase))
                        foreach (var x in Refl.Items(SafeGet(f, content))) { var n = x as string ?? BuildingName(x); if (n != null && Db.Buildings.ContainsKey(n)) c.Unlocked.Add(n); }
            Notes.Add("Plans obtenus : " + (c.Unlocked.Count > 0 ? string.Join(", ", c.Unlocked.ToArray()) : "NON LUS"));

            ReadRaces(c, state);
            Notes.Add("Espèces : " + (c.Races.Count > 0 ? string.Join(", ", c.Races.Select(x => x.Key + "×" + x.Value).ToArray()) : "NON LUES"));
            ReadGoods(c, state);
            Notes.Add("Stocks : " + (c.GoodsKnown ? c.Goods.Count + " produits" : "NON LUS"));

            var y = Refl.Num(Refl.Get(Svc("CalendarService"), "Year")); if (y.HasValue) c.Year = (int)y.Value;
            var hs = Svc("HostilityService"); var h = Refl.Num(Refl.Get(hs, "Level", "HostilityLevel", "level"));
            var hst = Refl.Get(state, "Hostility", "hostility"); h = h ?? Refl.Num(Refl.Get(hst, "level", "Level", "hostilityLevel"));
            if (h.HasValue) c.Hostility = (int)h.Value;
            var rs = Svc("ReputationService"); var rst = Refl.Get(state, "Reputation", "reputation");
            c.Impatience = Refl.Num(Refl.Get(rs, "ReputationPenalty", "reputationPenalty", "Penalty")) ?? Refl.Num(Refl.Get(rst, "reputationPenalty", "penalty", "ReputationPenalty"));
            Notes.Add(string.Format("Année {0}, hostilité {1}, impatience {2}", c.Year.HasValue ? c.Year.ToString() : "?", c.Hostility.HasValue ? c.Hostility.ToString() : "?", c.Impatience.HasValue ? c.Impatience.ToString() : "?"));
            return c;
        }

        static object SafeGet(FieldInfo f, object o) { try { return f.GetValue(o); } catch { return null; } }

        public static string BuildingName(object b)
        {
            if (b == null) return null;
            if (Refl.IsKind(b, "BuildingModel")) return Refl.NameOf(b);
            var m = Refl.Get(b, "BuildingModel", "Model", "model");
            var s = m as string ?? (m != null ? Refl.NameOf(m) : null);
            if (s != null) return s;
            var st = Refl.Get(b, "BuildingState", "state", "State");
            return Refl.Get(st, "model", "buildingModel") as string;
        }

        void ReadRaces(Ctx c, object state)
        {
            var vs = Svc("VillagersService");
            foreach (var n in new[] { "Races", "races", "RacesVillagers", "villagersByRace" })
            {
                var d = Refl.Get(vs, n) as IDictionary; if (d == null) continue;
                foreach (var k in d.Keys.Cast<object>().ToList())
                {
                    var name = k as string ?? Refl.NameOf(k);
                    if (name == null || !Db.Races.ContainsKey(name)) continue;
                    var num = Refl.Num(d[k]); int count = num.HasValue ? (int)num.Value : Refl.Items(d[k]).Count();
                    if (count > 0) c.Races[name] = count;
                }
                if (c.Races.Count > 0) return;
            }
            // Sinon : compter les états d'habitants (StateService.Actors).
            var actors = Refl.Get(state, "Actors", "actors"); if (actors == null) return;
            Dictionary<string, int> best = null;
            foreach (var f in Refl.Fields(actors.GetType()))
            {
                if (!Regex.IsMatch(f.Name, "villager|actor", RegexOptions.IgnoreCase)) continue;
                var tally = new Dictionary<string, int>();
                foreach (var v in Refl.Items(SafeGet(f, actors)))
                {
                    if (v is string) break;
                    var r = Refl.Get(v, "race", "Race", "raceName") as string;
                    if (r == null || !Db.Races.ContainsKey(r)) continue;
                    if (Equals(Refl.Get(v, "isDead", "isAlive"), true) && Refl.Get(v, "isAlive") == null) continue;
                    int k; tally.TryGetValue(r, out k); tally[r] = k + 1;
                }
                if (tally.Count > 0 && (best == null || tally.Values.Sum() > best.Values.Sum())) best = tally;
            }
            if (best != null) c.Races = best;
        }

        void ReadGoods(Ctx c, object state)
        {
            var svc = Svc("StorageService");
            var hosts = new[] { svc, Refl.Get(svc, "Main", "main", "Storage"), Svc("GoodsService") };
            foreach (var host in hosts)
            {
                if (host == null) continue;
                foreach (var m in new[] { "GetAmount", "GetGoodAmount", "CountGoods" })
                {
                    bool any = false;
                    foreach (var g in Db.Goods)
                    {
                        var n = Refl.Num(Refl.Call(host, m, g)); if (!n.HasValue) break;
                        any = true; if (n.Value > 0) c.Goods[g] = (int)n.Value;
                    }
                    if (any) { c.GoodsKnown = true; return; }
                }
            }
            // Sinon : le plus gros dictionnaire produit -> quantité des entrepôts.
            foreach (var root in new[] { svc, Refl.Get(state, "Buildings", "buildings") })
            {
                foreach (var o in Refl.FindObjects(root, 4, new Regex("Storage|GoodsCollection")))
                {
                    var d = Refl.Scan(o, 3, f => Regex.IsMatch(f.Name, "good", RegexOptions.IgnoreCase)).Goods;
                    if (d.Count > 0 && d.Values.Sum() > c.Goods.Values.Sum()) c.Goods = d;
                }
                if (c.Goods.Count > 0) { c.GoodsKnown = true; return; }
            }
        }

        // ------------------------------------------------------------------ Choix proposés
        /// <summary>Piliers réellement proposés (CornerstonesService.Picks). null = service illisible.</summary>
        public HashSet<string> CornerstoneOptions()
        {
            var picks = Refl.Get(Svc("CornerstonesService"), "Picks", "picks");
            if (picks == null) return null;
            var r = new HashSet<string>();
            foreach (var p in Refl.Items(picks)) foreach (var o in Refl.Items(Refl.Get(p, "options", "Options"))) { var s = o as string ?? Refl.NameOf(o); if (s != null) r.Add(s); }
            return r;
        }

        public List<object> NewcomerGroups()
        {
            var rx = new Regex("^Newcomer.*Group");
            foreach (var root in new[] { Svc("StateService"), Svc("NewcomersService") })
            {
                var l = root == null ? new List<object>() : Refl.FindObjects(root, 4, rx).Where(o => Refl.Scan(o, 4, null).Races.Count > 0).ToList();
                if (l.Count > 0) return l;
            }
            return new List<object>();
        }

        // ------------------------------------------------------------------ Notation d'un objet proposé
        public Rating Rate(object o, Kind kind, Scorer s)
        {
            if (o == null) return null;
            var str = o as string;
            if (str != null)
            {
                object m;
                if (kind == Kind.Order) { if (!Orders.TryGetValue(str, out m)) return null; }
                else if (kind == Kind.Blueprint) { if (!Buildings.TryGetValue(str, out m) && !Effects.TryGetValue(str, out m)) return null; }
                else if (!Effects.TryGetValue(str, out m) && !Buildings.TryGetValue(str, out m)) return null;
                o = m;
            }
            Rating r = null;
            if (Refl.IsKind(o, "BuildingModel")) { r = s.Building(Refl.NameOf(o)); r.Title = Refl.Display(o); }
            else if (Refl.IsKind(o, "EffectModel")) r = RateEffect(o, s);
            else if (kind == Kind.Newcomers)
            {
                var f = Refl.Scan(o, 4, null);
                if (f.Races.Count > 0) { r = s.Newcomers(f); r.Title = string.Join(" + ", f.Races.Select(x => x.Value + " " + Label(x.Key)).ToArray()); }
            }
            else if (kind == Kind.Order) r = RateOrder(o, s);
            else if (kind == Kind.Blueprint)
            {
                var f = Refl.Scan(o, 1, null);
                if (f.Buildings.Count == 1) { var n = f.Buildings.First(); r = s.Building(n); r.Title = Label(n); }
            }
            return r;
        }

        Rating RateEffect(object o, Scorer s)
        {
            Rating r;
            var n = Refl.NameOf(o);
            if (o.GetType().Name == "BuildingEffectModel")
            {
                var b = BuildingName(Refl.Get(o, "building", "Building", "buildingModel"));
                if (b != null) { r = s.Building(b); r.Title = Label(b); return r; }
            }
            var rar = Refl.Get(o, "rarity", "Rarity");
            r = s.Effect(n, rar != null ? rar.ToString() : null, Refl.Scan(o, 3, null));
            r.Title = Refl.Display(o);
            return r;
        }

        static readonly Regex RewardF = new Regex("reward", RegexOptions.IgnoreCase), GoalF = new Regex("logic|objective|goal|requirement", RegexOptions.IgnoreCase);

        Rating RateOrder(object o, Scorer s)
        {
            object model = Refl.IsKind(o, "OrderModel") ? o : null;
            if (model == null)
            {
                var m = Refl.Get(o, "model", "Model", "orderModel");
                model = Refl.IsKind(m, "OrderModel") ? m : null;
                if (model == null && m is string) Orders.TryGetValue((string)m, out model);
            }
            if (model == null) return null;

            // Objectifs : un ordre peut avoir plusieurs variantes selon la difficulté (setIndex).
            var goal = new Facts();
            var idx = Refl.Num(Refl.Get(o, "setIndex"));
            foreach (var f in Refl.Fields(model.GetType()))
            {
                if (!GoalF.IsMatch(f.Name)) continue;
                var v = SafeGet(f, model); if (v == null || v is string) continue;
                var items = Refl.Items(v).ToList();
                if (idx.HasValue && items.Count > (int)idx.Value && Regex.IsMatch(f.Name, "sets?$", RegexOptions.IgnoreCase)) v = items[(int)idx.Value];
                Merge(goal, Refl.Scan(new[] { v }, 6, null));
            }

            var rewards = new List<Rating>(); var rg = new Facts();
            foreach (var src in new[] { o, model })
            {
                foreach (var f in Refl.Fields(src.GetType()))
                {
                    if (!RewardF.IsMatch(f.Name)) continue;
                    var v = SafeGet(f, src);
                    foreach (var x in Refl.Items(v).DefaultIfEmpty(v)) AddReward(x, s, rewards, rg);
                }
                if (rewards.Count > 0 || rg.Goods.Count > 0) break;   // les récompenses de ce choix priment sur le modèle
            }
            var timed = Equals(Refl.Get(model, "canBeFailed", "isTimed"), true) || (Refl.Num(Refl.Get(model, "timeToFail")) ?? 0) > 0 && Equals(Refl.Get(model, "canBeFailed"), true);
            var r = s.Order(goal, rewards, rg, timed);
            r.Title = Refl.Display(model);
            return r;
        }


        void AddReward(object x, Scorer s, List<Rating> rewards, Facts rg)
        {
            var n = x as string; object m = x;
            if (n != null && !Effects.TryGetValue(n, out m)) return;
            if (m != null && !Refl.IsKind(m, "EffectModel")) m = Refl.Get(m, "effect", "Effect");   // rewards1[].effect
            if (m == null || !Refl.IsKind(m, "EffectModel")) return;
            var t = m.GetType().Name;
            if (t.StartsWith("GoodsEffect")) { Merge(rg, Refl.Scan(m, 3, null)); return; }
            if (t == "BuildingEffectModel" || Db.Effects.ContainsKey(Refl.NameOf(m) ?? "")) { rewards.Add(RateEffect(m, s)); return; }
            if (t.IndexOf("Reputation", StringComparison.Ordinal) >= 0) return;   // commune à tous les ordres
            var f = Refl.Scan(m, 3, null); if (f.Goods.Count > 0) Merge(rg, f);
        }

        static void Merge(Facts a, Facts b)
        {
            foreach (var x in b.Races) a.Races[x.Key] = Math.Max(x.Value, a.Races.ContainsKey(x.Key) ? a.Races[x.Key] : 0);
            foreach (var x in b.Goods) a.Goods[x.Key] = Math.Max(x.Value, a.Goods.ContainsKey(x.Key) ? a.Goods[x.Key] : 0);
            a.Buildings.UnionWith(b.Buildings); a.Effects.UnionWith(b.Effects);
        }
    }
}
