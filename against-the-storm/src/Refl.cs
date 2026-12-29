using System;
using System.Collections;
using System.Collections.Generic;
using System.Linq;
using System.Reflection;
using System.Text.RegularExpressions;

namespace StormAdvisor
{
    /// <summary>Lecture tolérante d'objets du jeu : un membre renommé donne null, jamais une exception.</summary>
    public static class Refl
    {
        const BindingFlags Inst = BindingFlags.Instance | BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.DeclaredOnly;
        const BindingFlags Stat = BindingFlags.Static | BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.FlattenHierarchy;
        static readonly Dictionary<Type, FieldInfo[]> fields = new Dictionary<Type, FieldInfo[]>();
        static readonly Dictionary<KeyValuePair<Type, string>, MemberInfo> members = new Dictionary<KeyValuePair<Type, string>, MemberInfo>();
        static readonly Dictionary<string, Type> types = new Dictionary<string, Type>();
        static Type[] gameTypes;

        public static Type[] GameTypes
        {
            get
            {
                if (gameTypes != null) return gameTypes;
                var l = new List<Type>();
                foreach (var a in AppDomain.CurrentDomain.GetAssemblies())
                {
                    Type[] ts;
                    try { ts = a.GetTypes(); } catch (ReflectionTypeLoadException e) { ts = e.Types; } catch { continue; }
                    l.AddRange(ts.Where(t => t != null && t.Namespace != null && t.Namespace.StartsWith("Eremite", StringComparison.Ordinal)));
                }
                if (l.Count > 0) gameTypes = l.ToArray();
                return l.ToArray();
            }
        }

        public static Type FindType(string simple)
        {
            Type t;
            if (types.TryGetValue(simple, out t)) return t;
            t = GameTypes.FirstOrDefault(x => x.Name == simple);
            if (t != null) types[simple] = t;
            return t;
        }

        static bool IsEngine(Type t) { return t == null || t == typeof(object) || (t.Namespace != null && (t.Namespace.StartsWith("UnityEngine") || t.Namespace.StartsWith("Sirenix"))); }
        public static bool IsGame(Type t) { return t != null && t.Namespace != null && t.Namespace.StartsWith("Eremite", StringComparison.Ordinal); }

        /// <summary>Tous les champs d'instance, y compris hérités, sans ceux du moteur.</summary>
        public static FieldInfo[] Fields(Type t)
        {
            FieldInfo[] r;
            if (fields.TryGetValue(t, out r)) return r;
            var l = new List<FieldInfo>();
            for (var x = t; !IsEngine(x); x = x.BaseType) l.AddRange(x.GetFields(Inst));
            return fields[t] = l.ToArray();
        }

        static MemberInfo Member(Type t, string name)
        {
            var k = new KeyValuePair<Type, string>(t, name); MemberInfo m;
            if (members.TryGetValue(k, out m)) return m;
            for (var x = t; x != null && m == null; x = x.BaseType)
            {
                m = (MemberInfo)x.GetProperties(Inst).FirstOrDefault(p => p.Name == name && p.CanRead && p.GetIndexParameters().Length == 0)
                    ?? x.GetFields(Inst).FirstOrDefault(f => f.Name == name);
            }
            return members[k] = m;
        }

        static object Read(MemberInfo m, object o)
        {
            try { var p = m as PropertyInfo; return p != null ? p.GetValue(o, null) : ((FieldInfo)m).GetValue(o); } catch { return null; }
        }

        /// <summary>Premier membre non nul parmi les noms donnés.</summary>
        public static object Get(object o, params string[] names)
        {
            if (o == null) return null;
            foreach (var n in names) { var m = Member(o.GetType(), n); if (m == null) continue; var v = Read(m, o); if (v != null) return v; }
            return null;
        }

        public static object GetStatic(Type t, string name)
        {
            for (var x = t; x != null && x != typeof(object); x = x.BaseType)
            {
                MemberInfo m = (MemberInfo)x.GetProperty(name, Stat) ?? x.GetField(name, Stat);
                if (m != null) return Read(m, null);
            }
            return null;
        }

        public static object Call(object o, string method, params object[] args)
        {
            if (o == null) return null;
            for (var x = o.GetType(); x != null; x = x.BaseType)
                foreach (var m in x.GetMethods(Inst))
                {
                    if (m.Name != method || m.IsGenericMethod) continue;
                    var ps = m.GetParameters();
                    if (ps.Length != args.Length || ps.Where((p, i) => args[i] == null || !p.ParameterType.IsInstanceOfType(args[i])).Any()) continue;
                    try { return m.Invoke(o, args); } catch { return null; }
                }
            return null;
        }

        public static float? Num(object v)
        {
            for (int i = 0; i < 3 && v != null; i++)
            {
                if (v is int || v is float || v is double || v is long || v is short || v is byte || v is uint) return Convert.ToSingle(v);
                v = Get(v, "Value", "value");   // ReactiveProperty
            }
            return null;
        }

        public static bool IsKind(object o, string baseTypeName)
        {
            for (var t = o == null ? null : o.GetType(); t != null; t = t.BaseType) if (t.Name == baseTypeName) return true;
            return false;
        }

        public static string NameOf(object model) { return model == null ? null : Get(model, "Name", "name") as string; }

        static readonly Regex Tag = new Regex("<[^>]+>"), Ws = new Regex(@"\s+");
        public static string Clean(string s) { return s == null ? "" : Ws.Replace(Tag.Replace(s, ""), " ").Trim(); }

        /// <summary>Nom affiché dans la langue du joueur.</summary>
        public static string Display(object model)
        {
            var v = Get(model, "DisplayName", "displayName");
            var s = v as string ?? Get(v, "Text") as string ?? Call(v, "GetText") as string;
            s = Clean(s);
            return s.Length > 0 ? s : NameOf(model);
        }

        public static IEnumerable<object> Items(object v)
        {
            if (v == null || v is string) yield break;
            var d = v as IDictionary;
            IEnumerable e = d != null ? d.Values : v as IEnumerable;
            if (e == null) yield break;
            // Copie : le jeu peut modifier la liste pendant la lecture.
            var l = new List<object>();
            try { foreach (var x in e) { l.Add(x); if (l.Count > 5000) break; } } catch { }
            foreach (var x in l) if (x != null) yield return x;
        }

        // ------------------------------------------------------------ Parcours de graphe
        class RefEq : IEqualityComparer<object>
        {
            bool IEqualityComparer<object>.Equals(object a, object b) { return ReferenceEquals(a, b); }
            public int GetHashCode(object o) { return System.Runtime.CompilerServices.RuntimeHelpers.GetHashCode(o); }
        }

        /// <summary>Relève les espèces, produits, bâtiments et effets cités dans un objet.</summary>
        public static Facts Scan(object root, int depth, Func<FieldInfo, bool> rootFilter)
        {
            var f = new Facts();
            Walk(root, depth, f, new HashSet<object>(new RefEq()), true, rootFilter);
            return f;
        }

        static void AddTo(Dictionary<string, int> d, string k, int n) { int o; d.TryGetValue(k, out o); d[k] = Math.Max(o, n); }

        static void Token(string s, int amount, Facts f)
        {
            if (string.IsNullOrEmpty(s)) return;
            if (Db.Races.ContainsKey(s)) AddTo(f.Races, s, amount);
            else if (Db.Goods.Contains(s)) AddTo(f.Goods, s, amount);
            else if (Db.Buildings.ContainsKey(s)) f.Buildings.Add(s);
            else if (Db.Effects.ContainsKey(s)) f.Effects.Add(s);
        }

        static bool ModelToken(object o, int amount, Facts f)
        {
            if (IsKind(o, "GoodModel")) { var n = NameOf(o); if (n != null) AddTo(f.Goods, n, amount); return true; }
            if (IsKind(o, "RaceModel")) { var n = NameOf(o); if (n != null) AddTo(f.Races, n, amount); return true; }
            if (IsKind(o, "BuildingModel")) { var n = NameOf(o); if (n != null) f.Buildings.Add(n); return true; }
            if (IsKind(o, "EffectModel")) { var n = NameOf(o); if (n != null) f.Effects.Add(n); return true; }
            return false;
        }

        static void Walk(object o, int depth, Facts f, HashSet<object> seen, bool isRoot, Func<FieldInfo, bool> filter)
        {
            if (o == null || depth < 0) return;
            var s = o as string;
            if (s != null) { Token(s, 1, f); return; }
            var t = o.GetType();
            if (t.IsPrimitive || t.IsEnum || o is Delegate) return;
            if (!t.IsValueType && !seen.Add(o)) return;
            if (!isRoot && ModelToken(o, 1, f)) return;

            var d = o as IDictionary;
            if (d != null)
            {
                foreach (var k in d.Keys.Cast<object>().ToList())
                {
                    object v = d[k]; float? n = Num(v); var ks = k as string;
                    int a = n.HasValue ? (int)n.Value : 1;
                    if (ks != null) Token(ks, a, f); else ModelToken(k, a, f);
                    if (!n.HasValue) Walk(v, depth - 1, f, seen, false, null);
                }
                return;
            }
            if (o is IEnumerable)
            {
                // Une même espèce peut apparaître une fois par habitant : on additionne.
                var strings = new List<string>();
                foreach (var x in Items(o)) { var xs = x as string; if (xs != null) strings.Add(xs); else Walk(x, depth - 1, f, seen, false, null); }
                foreach (var g in strings.GroupBy(x => x)) Token(g.Key, g.Count(), f);
                return;
            }
            if (!IsGame(t)) return;
            var fs = Fields(t);
            // Couple (produit, quantité) : Good, GoodRef, etc.
            var af = fs.FirstOrDefault(x => Regex.IsMatch(x.Name, "^<?(amount|count|quantity)", RegexOptions.IgnoreCase));
            int amount = 1; if (af != null) { var n = Num(Read(af, o)); if (n.HasValue) amount = Math.Max(1, (int)n.Value); }
            foreach (var x in fs)
            {
                if (filter != null && !filter(x)) continue;
                var v = Read(x, o);
                if (v == null) continue;
                var vs = v as string;
                if (vs != null) { Token(vs, amount, f); continue; }
                if (!x.FieldType.IsValueType && ModelToken(v, amount, f)) continue;
                Walk(v, depth - 1, f, seen, false, null);
            }
        }

        /// <summary>Cherche dans un graphe d'objets ceux dont le nom de type correspond.</summary>
        public static List<object> FindObjects(object root, int depth, Regex typeName)
        {
            var res = new List<object>(); var seen = new HashSet<object>(new RefEq());
            var q = new Queue<KeyValuePair<object, int>>(); q.Enqueue(new KeyValuePair<object, int>(root, depth));
            int budget = 4000;
            while (q.Count > 0 && budget-- > 0)
            {
                var e = q.Dequeue(); var o = e.Key;
                if (o == null || o is string || o.GetType().IsPrimitive || o.GetType().IsEnum || o is Delegate || !seen.Add(o)) continue;
                var t = o.GetType();
                if (typeName.IsMatch(t.Name) && IsGame(t) && !ReferenceEquals(o, root)) { res.Add(o); continue; }
                if (e.Value <= 0) continue;
                if (o is IEnumerable) { foreach (var x in Items(o)) q.Enqueue(new KeyValuePair<object, int>(x, e.Value - 1)); continue; }
                if (!IsGame(t) || IsKind(o, "ScriptableObject") || IsKind(o, "Component")) continue;
                foreach (var f in Fields(t)) q.Enqueue(new KeyValuePair<object, int>(Read(f, o), e.Value - 1));
            }
            return res;
        }
    }
}
