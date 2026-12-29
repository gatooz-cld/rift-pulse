using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;
using BepInEx;
using BepInEx.Configuration;
using UnityEngine;
using UnityEngine.Networking;

namespace StormAdvisor
{
    [BepInPlugin("gatooz.stormadvisor", "Storm Advisor", Version)]
    public class Plugin : BaseUnityPlugin
    {
        public const string Version = "0.2.0";

        class Slot { public object Option; public RectTransform Rect; public Rating Rating; }
        class Root { public Component Comp; public Kind? Kind; }

        readonly GameReader game = new GameReader();
        List<Type> rootTypes;
        readonly List<Root> roots = new List<Root>();
        List<Slot> slots = new List<Slot>();
        List<Box> texts = new List<Box>();
        Scorer scorer; string signature = "";
        float nextRoots, nextScan, nextContext, errorUntil;
        Kind kind; bool active; string message;
        float messageUntil;

        ConfigEntry<KeyCode> keyToggle, keyDetails, keyDiag;
        ConfigEntry<bool> autoUpdate, showLetters, showDetails, topLeftOnly;
        ConfigEntry<float> size;
        string overridesPath; DateTime overridesTime;

        void Awake()
        {
            gameObject.hideFlags = HideFlags.HideAndDontSave;   // sinon le jeu détruit l'objet au démarrage
            showLetters = Config.Bind("Affichage", "Actif", true, "Afficher les notes.");
            showDetails = Config.Bind("Affichage", "Details", false, "Afficher les raisons de chaque note dans le panneau en haut à gauche.");
            topLeftOnly = Config.Bind("Affichage", "SeulementEnHautAGauche", false, "true = aucune lettre près des choix, tout est dans le panneau en haut à gauche.");
            size = Config.Bind("Affichage", "Taille", 1f, new ConfigDescription("Taille des lettres.", new AcceptableValueRange<float>(0.5f, 2.5f)));
            keyToggle = Config.Bind("Touches", "AfficherMasquer", KeyCode.F7, "Afficher ou masquer les notes.");
            keyDetails = Config.Bind("Touches", "Details", KeyCode.F8, "Afficher ou masquer les raisons.");
            keyDiag = Config.Bind("Touches", "Diagnostic", KeyCode.F10, "Écrire le fichier de diagnostic.");
            autoUpdate = Config.Bind("Mise à jour", "Automatique", true, "Installer seul les nouvelles versions (actives au lancement suivant).");
            overridesPath = Path.Combine(Paths.ConfigPath, "StormAdvisor-notes-perso.txt");
            try
            {
                if (!File.Exists(overridesPath))
                    File.WriteAllText(overridesPath, "# Tes notes à toi : elles remplacent celles du mod. Une par ligne, relu automatiquement.\n# Nom du pilier ou du bâtiment (tel qu'affiché en jeu, ou en anglais) = S, A, B, C, D, E ou un nombre de 0 à 100\n# Exemple :\n# Protected Trade = S\n", new UTF8Encoding(false));
            }
            catch (Exception e) { Logger.LogWarning(e.Message); }
            Logger.LogInfo("Storm Advisor " + Version + " chargé. F7 : notes, F8 : raisons, F10 : diagnostic.");
            Updater.Clean(Info.Location);
            if (autoUpdate.Value) StartCoroutine(AutoUpdate());
        }

        IEnumerator AutoUpdate()
        {
            string version, sha;
            using (var rq = UnityWebRequest.Get(Updater.InfoUrl))
            {
                rq.timeout = 20; yield return rq.SendWebRequest();
                if (rq.result != UnityWebRequest.Result.Success) { Logger.LogInfo("Mise à jour non vérifiée : " + rq.error); yield break; }
                if (!Updater.IsNewer(rq.downloadHandler.text, Version, out version, out sha)) { Logger.LogInfo("Storm Advisor est à jour."); yield break; }
            }
            using (var rq = UnityWebRequest.Get(Updater.DllUrl(version)))
            {
                rq.timeout = 120; yield return rq.SendWebRequest();
                if (rq.result != UnityWebRequest.Result.Success) { Logger.LogWarning("Téléchargement impossible : " + rq.error); yield break; }
                try
                {
                    Updater.Install(Info.Location, rq.downloadHandler.data, sha);
                    Say("Storm Advisor " + version + " installé : relance le jeu pour l'activer", 15);
                    Logger.LogInfo("Version " + version + " installée, active au prochain lancement.");
                }
                catch (Exception e) { Say("Mise à jour " + version + " impossible (voir le journal BepInEx)", 15); Logger.LogWarning(e); }
            }
        }

        static bool Down(KeyCode k) { try { return UnityInput.Current.GetKeyDown(k); } catch { return false; } }

        void Update()
        {
            if (Down(keyToggle.Value)) { showLetters.Value = !showLetters.Value; Say(showLetters.Value ? "Notes affichées" : "Notes masquées"); }
            if (Down(keyDetails.Value)) { showDetails.Value = !showDetails.Value; nextScan = 0; }
            if (Down(keyDiag.Value)) Diagnostic();

            float now = Time.unscaledTime;
            if (now < nextScan || now < errorUntil) return;
            nextScan = now + 0.3f;
            try { Tick(now); }
            catch (Exception e)
            {
                // Une erreur ne doit jamais gêner le jeu : on se tait 10 s.
                active = false; slots.Clear(); errorUntil = now + 10;
                Logger.LogError(e);
            }
        }

        void Say(string s, float seconds = 4) { message = s; messageUntil = Time.unscaledTime + seconds; }

        // ------------------------------------------------------------------ Détection des fenêtres de choix
        static readonly Regex Ignored = new Regex("Button|Tooltip|Config|Marker|Alert|Notification|Counter|Icon|Tutorial", RegexOptions.IgnoreCase);
        static Kind? KindOf(string n)
        {
            if (Regex.IsMatch(n, "Newcomer")) return Kind.Newcomers;
            if (Regex.IsMatch(n, "ReputationReward|Blueprint|Wildcard|BuildingPick|BuildingsPick")) return Kind.Blueprint;
            if (Regex.IsMatch(n, "^Order")) return Kind.Order;
            if (Regex.IsMatch(n, "RewardPick|Cornerstone|RewardsPick")) return Kind.Cornerstone;
            return null;
        }

        void RefreshRoots()
        {
            if (rootTypes == null)
            {
                var all = Refl.GameTypes;
                if (all.Length == 0) return;
                rootTypes = all.Where(t => typeof(MonoBehaviour).IsAssignableFrom(t) && !t.IsAbstract && !t.ContainsGenericParameters
                    && !Ignored.IsMatch(t.Name) && KindOf(t.Name) != null && Regex.IsMatch(t.Name, "(Popup|Panel|Screen|Window|View|HUD)$")).ToList();
                Logger.LogInfo("Fenêtres suivies : " + string.Join(", ", rootTypes.Select(t => t.Name + "=" + KindOf(t.Name)).ToArray()));
            }
            roots.RemoveAll(r => r.Comp == null);
            foreach (var t in rootTypes)
                foreach (Component c in Resources.FindObjectsOfTypeAll(t))
                    if (c != null && c.gameObject.scene.IsValid() && !roots.Any(r => ReferenceEquals(r.Comp, c)))
                        roots.Add(new Root { Comp = c, Kind = KindOf(t.Name) });
        }

        static bool Visible(Component c)
        {
            if (c == null || !c.gameObject.activeInHierarchy) return false;
            var canvas = c.GetComponentInParent<Canvas>() ?? c.GetComponentInChildren<Canvas>();
            if (canvas == null || !canvas.isActiveAndEnabled) return false;
            for (var t = c.transform; t != null; t = t.parent)
            {
                var g = t.GetComponent<CanvasGroup>();
                if (g != null && g.alpha < 0.3f) return false;
            }
            return true;
        }

        void Tick(float now)
        {
            if (!showLetters.Value || !game.InGame) { active = false; slots.Clear(); if (!game.InGame) { roots.Clear(); signature = ""; } return; }
            if (now >= nextRoots) { nextRoots = now + 3; RefreshRoots(); LoadOverrides(); }

            List<Slot> found = null; Root from = null;
            foreach (var r in roots)
            {
                if (!Visible(r.Comp)) continue;
                var s = FindSlots(r.Comp, r.Kind.Value);
                if (s.Count > 0 && (found == null || s.Count(x => x.Rect != null) > found.Count(x => x.Rect != null))) { found = s; from = r; }
            }
            if (found == null) { active = false; slots.Clear(); signature = ""; return; }

            kind = from.Kind.Value;
            var sig = kind + "|" + string.Join("|", found.Select(x => (x.Option as string ?? Refl.NameOf(x.Option) ?? "") + System.Runtime.CompilerServices.RuntimeHelpers.GetHashCode(x.Option)).ToArray());
            if (sig != signature || now >= nextContext)
            {
                if (sig != signature) game.ClearLabels();
                scorer = new Scorer(game.ReadContext());
                nextContext = now + 3; signature = sig;
            }
            foreach (var s in found) s.Rating = game.Rate(s.Option, kind, scorer);
            slots = found.Where(s => s.Rating != null).ToList();
            active = slots.Count > 0;
            texts = active ? TextBoxes(from.Comp) : new List<Box>();
        }

        void LoadOverrides()
        {
            try
            {
                var t = File.GetLastWriteTimeUtc(overridesPath); if (t == overridesTime) return;
                overridesTime = t; Db.LoadOverrides(File.ReadAllLines(overridesPath));
            }
            catch { }
        }

        // ------------------------------------------------------------------ Quelle carte montre quel choix ?
        static bool IsOption(object v, Kind k, HashSet<string> cornerstones)
        {
            var s = v as string; var n = s ?? (v is UnityEngine.Object || Refl.IsKind(v, "EffectModel") ? Refl.NameOf(v) : null);
            switch (k)
            {
                case Kind.Cornerstone: return n != null && (s == null ? Refl.IsKind(v, "EffectModel") : true) && (cornerstones != null ? cornerstones.Contains(n) : s == null || Db.Effects.ContainsKey(n));
                case Kind.Blueprint:
                    if (s != null) return Db.Buildings.ContainsKey(s);
                    return Refl.IsKind(v, "BuildingModel") || v.GetType().Name == "BuildingEffectModel"
                        || (Regex.IsMatch(v.GetType().Name, "^(ReputationReward|BuildingPick)") && !(v is Component) && Refl.Scan(v, 1, null).Buildings.Count == 1);
                case Kind.Order: return s == null && (Regex.IsMatch(v.GetType().Name, "^OrderPick") && !(v is Component) || Refl.IsKind(v, "OrderModel"));
                default: return s == null && !(v is Component) && Regex.IsMatch(v.GetType().Name, "^Newcomer.*Group");
            }
        }

        List<Slot> FindSlots(Component root, Kind k)
        {
            var corner = k == Kind.Cornerstone ? game.CornerstoneOptions() : null;
            if (corner != null && corner.Count == 0) return new List<Slot>();   // aucun pilier à choisir en ce moment

            // 1) Le composant de la carte garde une référence vers le choix.
            var groups = new Dictionary<Type, List<Slot>>();
            foreach (var c in root.GetComponentsInChildren<MonoBehaviour>(false))
            {
                if (c == null || c == root || !Refl.IsGame(c.GetType())) continue;
                var rt = c.transform as RectTransform; if (rt == null) continue;
                foreach (var f in Refl.Fields(c.GetType()))
                {
                    if (f.FieldType.IsPrimitive || f.FieldType.IsEnum || typeof(Component).IsAssignableFrom(f.FieldType)) continue;
                    object v; try { v = f.GetValue(c); } catch { continue; }
                    if (v == null || !IsOption(v, k, corner)) continue;
                    List<Slot> l; if (!groups.TryGetValue(c.GetType(), out l)) groups[c.GetType()] = l = new List<Slot>();
                    l.Add(new Slot { Option = v, Rect = rt }); break;
                }
            }
            var best = groups.Values.Where(g => g.Count <= 10)
                .OrderByDescending(g => g.Count >= 2).ThenByDescending(g => g.Average(s => Area(s.Rect))).FirstOrDefault();
            if (best != null) return best;

            // 2) Sinon on reconnaît le nom affiché sur la carte.
            var names = new Dictionary<string, string>();
            IEnumerable<string> pool = k == Kind.Cornerstone ? (corner ?? (IEnumerable<string>)Db.Effects.Keys) : k == Kind.Blueprint ? Db.Buildings.Keys : k == Kind.Order ? game.Orders.Keys : new string[0];
            foreach (var n in pool) { var d = game.Label(n); if (!string.IsNullOrEmpty(d)) names[d.ToLowerInvariant()] = n; }
            var hits = new List<KeyValuePair<string, Transform>>();
            if (names.Count > 0)
                foreach (var t in Texts(root))
                {
                    string n; if (names.TryGetValue(Refl.Clean(Refl.Get(t, "text") as string).ToLowerInvariant(), out n) && !hits.Any(h => h.Key == n)) hits.Add(new KeyValuePair<string, Transform>(n, t.transform));
                }
            if (hits.Count > 0 && hits.Count <= 10)
                return hits.Select(h => new Slot { Option = h.Key, Rect = CardOf(h.Value, root.transform, hits.Select(x => x.Value).Where(x => x != h.Value).ToList()) }).ToList();

            // 3) Sinon la liste vient du service, et la note va dans le panneau.
            if (k == Kind.Cornerstone && corner != null) return corner.Select(n => new Slot { Option = n }).ToList();
            if (k == Kind.Newcomers) return game.NewcomerGroups().Select(g => new Slot { Option = g }).ToList();
            return new List<Slot>();
        }

        /// <summary>Remonte du texte jusqu'au plus grand parent qui ne contient aucun autre choix.</summary>
        static RectTransform CardOf(Transform t, Transform root, List<Transform> others)
        {
            var cur = t;
            for (int i = 0; others.Count == 0 ? i < 2 : cur.parent != null; i++)
            {
                var p = cur.parent;
                if (p == null || p == root || !(p is RectTransform) || others.Any(o => o.IsChildOf(p))) break;
                cur = p;
            }
            return cur as RectTransform;
        }

        static IEnumerable<Component> Texts(Component root)
        {
            return root.GetComponentsInChildren<MonoBehaviour>(false).Where(c => c != null && c.isActiveAndEnabled && (Refl.IsKind(c, "TMP_Text") || c.GetType().FullName == "UnityEngine.UI.Text")).Cast<Component>();
        }

        List<Box> TextBoxes(Component root)
        {
            var l = new List<Box>();
            foreach (var t in Texts(root))
            {
                if (Refl.Clean(Refl.Get(t, "text") as string).Length == 0) continue;
                Box b; if (ScreenBox(t.transform as RectTransform, out b)) l.Add(b);
            }
            return l;
        }

        static float Area(RectTransform r) { return Mathf.Abs(r.rect.width * r.rect.height); }

        static readonly Vector3[] corners = new Vector3[4];
        static bool ScreenBox(RectTransform r, out Box b)
        {
            b = new Box();
            if (r == null || !r.gameObject.activeInHierarchy) return false;
            var canvas = r.GetComponentInParent<Canvas>(); if (canvas == null) return false;
            canvas = canvas.rootCanvas;
            var cam = canvas.renderMode == RenderMode.ScreenSpaceOverlay ? null : canvas.worldCamera ?? Camera.main;
            r.GetWorldCorners(corners);
            float x0 = float.MaxValue, y0 = float.MaxValue, x1 = float.MinValue, y1 = float.MinValue;
            foreach (var w in corners)
            {
                var p = cam == null ? w : cam.WorldToScreenPoint(w);
                x0 = Mathf.Min(x0, p.x); x1 = Mathf.Max(x1, p.x); y0 = Mathf.Min(y0, p.y); y1 = Mathf.Max(y1, p.y);
            }
            b = new Box(x0, Screen.height - y1, x1 - x0, y1 - y0);
            return b.W > 1 && b.H > 1 && b.X < Screen.width && b.Y < Screen.height && b.X + b.W > 0 && b.Y + b.H > 0;
        }

        // ------------------------------------------------------------------ Dessin (n'intercepte aucun clic)
        static readonly Dictionary<string, Color> Colors = new Dictionary<string, Color>
        {
            { "S", new Color(1f, .78f, .2f) }, { "A", new Color(.42f, .82f, .38f) }, { "B", new Color(.3f, .72f, .85f) },
            { "C", new Color(.86f, .84f, .74f) }, { "D", new Color(.95f, .57f, .25f) }, { "E", new Color(.88f, .3f, .28f) }
        };
        Texture2D disc, panel; GUIStyle letter, line, small;

        void Styles()
        {
            if (disc != null) return;
            disc = new Texture2D(64, 64, TextureFormat.ARGB32, false) { hideFlags = HideFlags.HideAndDontSave };
            for (int y = 0; y < 64; y++)
                for (int x = 0; x < 64; x++)
                {
                    float d = Mathf.Sqrt((x - 31.5f) * (x - 31.5f) + (y - 31.5f) * (y - 31.5f));
                    disc.SetPixel(x, y, new Color(1, 1, 1, Mathf.Clamp01(31.5f - d)));
                }
            disc.Apply();
            panel = new Texture2D(1, 1) { hideFlags = HideFlags.HideAndDontSave }; panel.SetPixel(0, 0, new Color(.06f, .07f, .1f, .9f)); panel.Apply();
            letter = new GUIStyle { alignment = TextAnchor.MiddleCenter, fontStyle = FontStyle.Bold };
            line = new GUIStyle { fontStyle = FontStyle.Bold, clipping = TextClipping.Clip }; line.normal.textColor = Color.white;
            small = new GUIStyle { wordWrap = true }; small.normal.textColor = new Color(.8f, .82f, .86f);
        }

        void Badge(Box b, Rating r, bool best)
        {
            var old = GUI.color; float m = b.W * 0.07f;
            GUI.color = best ? Color.white : new Color(0, 0, 0, .85f); GUI.DrawTexture(new Rect(b.X, b.Y, b.W, b.H), disc);
            GUI.color = new Color(.07f, .08f, .11f, 1); GUI.DrawTexture(new Rect(b.X + m, b.Y + m, b.W - 2 * m, b.H - 2 * m), disc);
            GUI.color = old;
            letter.fontSize = Mathf.RoundToInt(b.W * 0.62f); letter.normal.textColor = Colors[r.Grade];
            GUI.Label(new Rect(b.X, b.Y, b.W, b.H), r.Grade, letter);
        }

        void OnGUI()
        {
            if (Event.current.type != EventType.Repaint) return;
            float k = Screen.height / 1080f * size.Value;
            Styles();
            if (message != null && Time.unscaledTime < messageUntil)
            {
                line.fontSize = Mathf.RoundToInt(18 * k);
                GUI.DrawTexture(new Rect(12 * k, 12 * k, 760 * k, 34 * k), panel); GUI.Label(new Rect(22 * k, 18 * k, 740 * k, 26 * k), message, line);
            }
            if (!active || slots.Count == 0) return;

            float top = slots.Max(s => s.Rating.Score);
            bool needPanel = showDetails.Value || topLeftOnly.Value;
            if (!topLeftOnly.Value)
            {
                var boxes = new List<KeyValuePair<Slot, Box>>();
                foreach (var s in slots) { Box b; if (ScreenBox(s.Rect, out b)) boxes.Add(new KeyValuePair<Slot, Box>(s, b)); else needPanel = true; }
                var cards = boxes.Select(x => x.Value).ToList(); var used = new List<Box>(texts);
                foreach (var x in boxes)
                {
                    var p = Layout.Place(x.Value, 46 * k, Screen.width, Screen.height, used, cards);
                    if (p == null) { needPanel = true; continue; }
                    used.Add(p.Value); Badge(p.Value, x.Key.Rating, x.Key.Rating.Score >= top);
                }
            }
            if (needPanel) Panel(k, top);
        }

        void Panel(float k, float top)
        {
            float x = 12 * k, y = 54 * k, w = 430 * k, bs = 34 * k;
            line.fontSize = Mathf.RoundToInt(17 * k); small.fontSize = Mathf.RoundToInt(13.5f * k);
            var rows = slots.OrderByDescending(s => s.Rating.Score).Select(s =>
            {
                var why = showDetails.Value ? s.Rating.Reasons(3) : "";
                return new { s.Rating, Why = why, H = Mathf.Max(bs, 24 * k + (why.Length > 0 ? small.CalcHeight(new GUIContent(why), w - bs - 34 * k) : 0)) + 8 * k };
            }).ToList();
            GUI.DrawTexture(new Rect(x, y, w, rows.Sum(r => r.H) + 10 * k), panel);
            y += 8 * k;
            foreach (var r in rows)
            {
                Badge(new Box(x + 8 * k, y, bs, bs), r.Rating, r.Rating.Score >= top);
                GUI.Label(new Rect(x + bs + 18 * k, y + 1 * k, w - bs - 26 * k, 24 * k), r.Rating.Title ?? "?", line);
                if (r.Why.Length > 0) GUI.Label(new Rect(x + bs + 18 * k, y + 24 * k, w - bs - 34 * k, r.H), r.Why, small);
                y += r.H;
            }
        }

        // ------------------------------------------------------------------ Diagnostic
        void Diagnostic()
        {
            var sb = new StringBuilder();
            Action<string, Action> part = (t, a) => { sb.AppendLine().AppendLine("## " + t); try { a(); } catch (Exception e) { sb.AppendLine("ERREUR " + e); } };
            sb.AppendLine("Storm Advisor " + Version + " — jeu " + Application.version + " — Unity " + Application.unityVersion + " — " + Screen.width + "x" + Screen.height);
            part("Partie", () => { sb.AppendLine("InGame=" + game.InGame); game.ReadContext(); foreach (var n in game.Notes) sb.AppendLine(n); });
            part("Réglages", () => sb.AppendLine(string.Format("effets {0}, bâtiments {1}, produits {2}, ordres {3}, espèces {4}", game.Effects.Count, game.Buildings.Count, game.Goods.Count, game.Orders.Count, game.Races.Count)));
            part("Piliers proposés", () => { var c = game.CornerstoneOptions(); sb.AppendLine(c == null ? "NON LUS" : string.Join(", ", c.ToArray())); });
            part("Notes affichées", () => { foreach (var s in slots) sb.AppendLine(kind + " | " + s.Rating.Grade + " " + s.Rating.Score.ToString("0") + " | " + s.Rating.Title + " | " + s.Rating.Reasons(9)); });
            part("Fenêtres ouvertes", () =>
            {
                foreach (var t in Refl.GameTypes.Where(t => typeof(MonoBehaviour).IsAssignableFrom(t) && !t.IsAbstract && !t.ContainsGenericParameters && Regex.IsMatch(t.Name, "Popup$|Panel$")))
                    foreach (Component c in Resources.FindObjectsOfTypeAll(t))
                    {
                        if (c == null || !c.gameObject.scene.IsValid() || !c.gameObject.activeInHierarchy) continue;
                        sb.AppendLine("- " + t.FullName + " visible=" + Visible(c));
                        if (!Regex.IsMatch(t.Name, "Popup$") || !Visible(c)) continue;
                        foreach (var g in c.GetComponentsInChildren<MonoBehaviour>(false).Where(m => m != null && Refl.IsGame(m.GetType())).GroupBy(m => m.GetType()))
                            sb.AppendLine("    " + g.Key.Name + " ×" + g.Count() + " { " + string.Join(", ", Refl.Fields(g.Key).Select(f => f.FieldType.Name + " " + f.Name).ToArray()) + " }");
                    }
            });
            part("Types utiles", () =>
            {
                foreach (var t in Refl.GameTypes.Where(t => !t.Name.Contains("<") && Regex.IsMatch(t.Name, "^(I?(Cornerstones|ReputationRewards|Newcomers|Orders|Villagers|Storage|Hostility|Reputation|GameContent)Service|Order(State|PickState|Model)|RewardPickState|ReputationReward.*|Newcomer.*|ContentState|ActorsState|VillagerState|HostilityState|ReputationState)$")))
                    sb.AppendLine(t.FullName + " { " + string.Join(", ", Refl.Fields(t).Select(f => f.FieldType.Name + " " + f.Name).ToArray()) + " } props { " + string.Join(", ", t.GetProperties().Select(p => p.Name).ToArray()) + " }");
            });
            try
            {
                var path = Path.Combine(Paths.BepInExRootPath, "StormAdvisor-diagnostic.txt");
                File.WriteAllText(path, sb.ToString()); Say("Diagnostic écrit : BepInEx\\StormAdvisor-diagnostic.txt"); Logger.LogInfo(path);
            }
            catch (Exception e) { Say("Diagnostic impossible : " + e.Message); }
        }
    }
}
