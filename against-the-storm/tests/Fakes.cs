// Imitation des classes du jeu. Les noms marqués (vérifié) viennent du code source de mods publics, les autres sont supposés.
using System.Collections.Generic;
namespace Eremite
{
    public class LocaText { public string t; public string GetText() => t; }
    public class SO0 { public string name; public string Name => name; public LocaText displayName; }
    public class GameMB { protected static bool IsGameActive => true; protected static Services.StateService StateService = new(); protected static Services.CornerstonesService CornerstonesService = new();
        protected static Services.BuildingsService BuildingsService = new(); protected static Services.CalendarService CalendarService = new(); protected static Services.VillagersService VillagersService = new();
        protected static Services.StorageService StorageService = new(); protected static Services.HostilityService HostilityService = new();
        public static Services.StateService S => StateService; public static Services.CornerstonesService C => CornerstonesService; public static Services.BuildingsService B => BuildingsService;
        public static Services.VillagersService V => VillagersService; public static Services.StorageService St => StorageService; public static Services.CalendarService Cal => CalendarService; public static Services.HostilityService H => HostilityService; }
    public class MB { protected static Model.Settings Settings = new(); public static Model.Settings Set => Settings; }
}
namespace Eremite.Model
{
    public class Settings { public EffectModel[] effects; public BuildingModel[] Buildings; public GoodModel[] Goods; public Orders.OrderModel[] orders; public RaceModel[] Races; }
    public class GoodModel : SO0 { } public class RaceModel : SO0 { } public class BuildingModel : SO0 { }
    public class EffectModel : SO0 { public string rarity = "Epic"; }
    public class BuildingEffectModel : EffectModel { public BuildingModel building; }
    public class GoodsEffectModel : EffectModel { public GoodRef good; }
    public class GoodRef { public GoodModel good; public int amount; }
    public struct Good { public string name; public int amount; }
    public class ReactiveProperty { public int Value { get; set; } }
}
namespace Eremite.Model.Orders
{
    public class OrderLogic : SO0 { } public class GoodLogic : OrderLogic { public GoodRef good; } public class RaceLogic : OrderLogic { public RaceModel race; public int amount; }
    public class LogicsSet { public OrderLogic[] logics; } public class RewardEntry { public EffectModel effect; public int chance; }
    public class OrderModel : SO0 { public LogicsSet[] logicsSets; public RewardEntry[] rewards1; public bool canBeFailed; public float timeToFail; }
}
namespace Eremite.Model.State
{
    public class RewardPickState { public List<string> options; }
    public class OrderPickState { public string model; public int setIndex; public List<string> rewards; }
    public class NewcomersGroup { public Dictionary<string, int> races; public List<Good> goods; }
    public class NewcomersState { public List<NewcomersGroup> newcomers = new(); }
    public class ContentState { public List<string> buildings = new(); }
}
namespace Eremite.Services
{
    public class StateService { public Model.State.ContentState Content = new(); public Model.State.NewcomersState Newcomers = new(); }
    public class CornerstonesService { public List<Model.State.RewardPickState> Picks = new(); }
    public class Building { public Model.BuildingModel BuildingModel { get; set; } }
    public class BuildingsService { public Dictionary<int, Building> Buildings { get; } = new(); }
    public class CalendarService { public int Year { get; set; } = 2; }
    public class HostilityService { public Model.ReactiveProperty Level = new(); }
    public class VillagersService { public Dictionary<string, List<object>> Races { get; } = new(); }
    public class StorageService { public Dictionary<string, int> g = new(); public int GetAmount(string n) => g.TryGetValue(n, out var v) ? v : 0; }
}
