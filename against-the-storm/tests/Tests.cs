using System; using System.Collections.Generic; using System.Linq; using Eremite; using Eremite.Model; using Eremite.Model.Orders; using Eremite.Model.State; using StormAdvisor;
static class T
{
    static int fail, n;
    static void Ok(bool c, string s) { n++; if (!c) { fail++; Console.WriteLine("ÉCHEC : " + s); } }
    static LocaText L(string s) => new LocaText { t = s };
    static void Main()
    {
        var set = MB.Set;
        set.Goods = Db.Goods.Select(g => new GoodModel { name = g, displayName = L("fr " + g.Substring(g.IndexOf(']') + 1).Trim()) }).ToArray();
        set.Races = Db.Races.Keys.Select(g => new RaceModel { name = g, displayName = L(g) }).ToArray();
        set.Buildings = Db.Buildings.Values.Select(g => new BuildingModel { name = g.Name, displayName = L("<b>" + g.English + "</b>") }).ToArray();
        GoodModel G(string s) => set.Goods.First(x => x.name.EndsWith("] " + s)); BuildingModel B(string s) => set.Buildings.First(x => x.name == s);
        set.effects = Db.Effects.Values.Select(e => new EffectModel { name = e.Name, displayName = L(e.English) })
            .Append(new BuildingEffectModel { name = "Cookhouse Blueprint", displayName = L("Cookhouse"), building = B("Cookhouse") })
            .Append(new GoodsEffectModel { name = "Amber 20", good = new GoodRef { good = G("Amber"), amount = 20 } })
            .Append(new EffectModel { name = "Nouveau pilier", displayName = L("Nouveau"), rarity = "Legendary" }).ToArray();
        OrderModel O(string nm, params OrderLogic[] l) => new OrderModel { name = nm, displayName = L(nm), logicsSets = new[] { new LogicsSet { logics = new OrderLogic[] { new RaceLogic { race = set.Races.First(r => r.name == "Bat"), amount = 3 } } }, new LogicsSet { logics = l } }, rewards1 = new RewardEntry[0] };
        set.orders = new[] { O("Facile", new GoodLogic { good = new GoodRef { good = G("Planks"), amount = 20 } }), O("Dur", new GoodLogic { good = new GoodRef { good = G("Wine"), amount = 40 } }), O("Impossible", new RaceLogic { race = set.Races.First(r => r.name == "Frog"), amount = 6 }) };

        // Partie : humains + lézards + renards, une scierie et des camps, année 2
        foreach (var (r, c) in new[] { ("Human", 8), ("Lizard", 6), ("Foxes", 4) }) GameMB.V.Races[r] = Enumerable.Repeat(new object(), c).ToList();
        int id = 0; foreach (var b in new[] { "Lumbermill", "Primitive Trapper's Camp", "Primitive Forager's Camp", "Crude Workstation", "Field Kitchen", "SmallFarm" }) GameMB.B.Buildings[id++] = new Eremite.Services.Building { BuildingModel = B(b) };
        GameMB.S.Content.buildings.Add("Brewery");
        GameMB.St.g["[Mat Processed] Planks"] = 45; GameMB.St.g["[Mat Raw] Wood"] = 120; GameMB.St.g["[Food Raw] Meat"] = 60; GameMB.St.g["[Valuable] Amber"] = 12; GameMB.H.Level.Value = 4;
        GameMB.C.Picks.Add(new RewardPickState { options = new List<string> { "Hostility for Sales", "Beaver Resolve for Wine Prod" } });

        var gr = new GameReader(); Ok(gr.InGame, "InGame");
        var ctx = gr.ReadContext(); foreach (var x in gr.Notes) Console.WriteLine("  " + x);
        Ok(ctx.Races.Count == 3 && ctx.Races["Human"] == 8, "espèces"); Ok(ctx.Stock("[Mat Processed] Planks") == 45 && ctx.GoodsKnown, "stocks");
        Ok(ctx.Built.Count == 6 && ctx.Unlocked.Contains("Brewery"), "bâtiments"); Ok(ctx.Year == 2 && ctx.Hostility == 4, "année/hostilité");
        Ok(gr.CornerstoneOptions().Count == 2, "piliers proposés"); Ok(gr.Label("Cookhouse") == "Cookhouse", "balises retirées");
        var s = new Scorer(ctx);
        Rating P(object o, Kind k) { var r = gr.Rate(o, k, s); if (r != null) Console.WriteLine($"  {k,-11} {r.Grade} {r.Score,3:0} {r.Title,-32} {r.Reasons(3)}"); return r; }

        var pt = P("Hostility for Sales", Kind.Cornerstone); var vt = P("Beaver Resolve for Wine Prod", Kind.Cornerstone);
        Ok(pt.Grade == "S", "Protected Trade = S"); Ok(vt.Grade == "E", "Vineyard Town sans castor = E");
        foreach (var e in new[] { "No Quality Control", "Lost Supplies", "Meat Specialization", "Bigger Pans", "Back to Nature", "Fox Friendship", "Harpy Friendship", "Firelink Ritual", "Calming Water", "Grain Delivery Line", "Rebellious Spirit", "Woodcutter's Prayer", "Local Taxes" }) P(Db.Effects.Values.First(x => x.English == e).Name, Kind.Cornerstone);
        Ok(P("Extra Fox Newcommers", Kind.Cornerstone).Score > P("Extra Harpy Newcommers", Kind.Cornerstone).Score + 30, "espèce présente > absente");
        Ok(P("Nouveau pilier", Kind.Cornerstone).Grade == "B", "pilier inconnu");
        var bl = Db.Buildings.Keys.Where(x => !x.StartsWith("Flawless") && !x.StartsWith("Holy") && !x.StartsWith("Hallowed") && !x.StartsWith("Primitive")).Select(x => (x, r: s.Building(x))).OrderByDescending(x => x.r.Score).ToList();
        Console.WriteLine("  PLANS " + string.Join(" ", bl.GroupBy(x => x.r.Grade).Select(g => "\n   " + g.Key + ": " + string.Join(", ", g.Select(x => x.x + " " + x.r.Score.ToString("0"))))));
        Ok(P(set.effects.First(x => x.name == "Cookhouse Blueprint"), Kind.Blueprint).Title == "Cookhouse", "plan -> bâtiment"); P("Clan Hall", Kind.Blueprint); P("Smelter", Kind.Blueprint);
        Ok(s.Building("Lumbermill").Grade == "E", "bâtiment déjà possédé");
        Ok(bl.Select(x => x.r.Grade).Distinct().Count() >= 5, "les plans se répartissent sur l'échelle");
        var o1 = P(new OrderPickState { model = "Facile", setIndex = 1, rewards = new List<string> { "Cookhouse Blueprint" } }, Kind.Order);
        var o2 = P(new OrderPickState { model = "Dur", setIndex = 1, rewards = new List<string> { "Amber 20" } }, Kind.Order);
        var o3 = P(new OrderPickState { model = "Impossible", setIndex = 1, rewards = new List<string> { "Hostility for Sales" } }, Kind.Order);
        Ok(o1.Score > o2.Score && o2.Score > o3.Score, "ordres : facile > dur > impossible"); Ok(!o1.Why.Any(w => w.Value.Contains("Chauves")), "seule la variante setIndex est lue");
        GameMB.S.Newcomers.newcomers.Add(new NewcomersGroup { races = new() { ["Lizard"] = 3, ["Human"] = 3 }, goods = new() { new Good { name = "[Valuable] Amber", amount = 15 } } });
        GameMB.S.Newcomers.newcomers.Add(new NewcomersGroup { races = new() { ["Foxes"] = 2 }, goods = new() { new Good { name = "[Mat Raw] Clay", amount = 10 } } });
        var ng = gr.NewcomerGroups(); Ok(ng.Count == 2, "groupes de nouveaux venus : " + ng.Count);
        var nw = ng.Select(x => P(x, Kind.Newcomers)).ToList(); Ok(nw[0].Score > nw[1].Score && nw[0].Title.Contains("3"), "meilleur groupe");
        Db.LoadOverrides(new[] { "# x", "Vineyard Town = S" }); Ok(s.Effect("Beaver Resolve for Wine Prod", null, null).Grade == "S", "note perso"); Db.LoadOverrides(new string[0]);
        // Rien de lisible : jamais d'exception, notes de base
        var s0 = new Scorer(new Ctx()); foreach (var e in Db.Effects.Keys) { var q = s0.Effect(e, null, null); Ok(q.Score >= 0 && q.Score <= 100, e); } foreach (var b in Db.Buildings.Keys) s0.Building(b);
        // Répartition des piliers dans cette partie
        Console.WriteLine("  PILIERS " + string.Join(" ", Db.Effects.Values.GroupBy(e => e.English).Select(g => s.Effect(g.First().Name, null, null).Grade).GroupBy(g => g).OrderBy(g => "SABCDE".IndexOf(g.Key)).Select(g => g.Key + "=" + g.Count())));
        // Placement
        var card = new Box(400, 200, 300, 500); var none = new List<Box>();
        var p = Layout.Place(card, 46, 1920, 1080, none, none).Value; Ok(p.Y >= 700, "sous la carte");
        p = Layout.Place(card, 46, 1920, 1080, new List<Box> { new Box(400, 700, 300, 40) }, none).Value; Ok(p.Y > 700 && !p.Hits(new Box(400, 700, 300, 40)), "évite un texte sous la carte");
        p = Layout.Place(new Box(400, 500, 300, 575), 46, 1920, 1080, none, none).Value; Ok(p.Y < 500, "carte en bas d'écran : au-dessus");
        Ok(Layout.Place(new Box(0, 0, 1920, 1080), 46, 1920, 1080, new List<Box> { new Box(0, 0, 1920, 1080) }, none) == null, "pas de place : panneau");
        // Mise à jour
        var data = new byte[] { 77, 90, 1, 2 }; var sha = Updater.Sha(data); string v, h;
        Ok(Updater.IsNewer("0.10.0 " + sha + "\n", "0.9.0", out v, out h) && v == "0.10.0" && h == sha, "0.10.0 > 0.9.0");
        Ok(!Updater.IsNewer("0.2.0 " + sha, "0.2.0", out v, out h) && !Updater.IsNewer("0.1.0 " + sha, "0.2.0", out v, out h) && !Updater.IsNewer("<html>404", "0.2.0", out v, out h), "pas de mise à jour");
        var dir = System.IO.Directory.CreateTempSubdirectory().FullName; var dll = System.IO.Path.Combine(dir, "StormAdvisor.dll"); System.IO.File.WriteAllText(dll, "ancien");
        bool refused = false; try { Updater.Install(dll, data, new string('0', 64)); } catch { refused = true; }
        Ok(refused && System.IO.File.ReadAllText(dll) == "ancien", "fichier altéré refusé, ancien conservé");
        Updater.Install(dll, data, sha); Ok(System.IO.File.ReadAllBytes(dll).SequenceEqual(data), "nouvelle DLL en place");
        Updater.Clean(dll); Ok(System.IO.Directory.GetFiles(dir).Length == 1, "ménage"); System.IO.Directory.Delete(dir, true);
        Console.WriteLine($"{n - fail}/{n} tests réussis"); Environment.Exit(fail > 0 ? 1 : 0);
    }
}
