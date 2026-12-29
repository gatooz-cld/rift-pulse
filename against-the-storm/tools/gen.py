# Générateur de data/*.tsv. Entrées à préparer (chemins à adapter) : un clone d'AgainstTheStormAPI (dump.py)
# et planner.txt, les données de https://againstthestorm.wiki/tools/production-planner.
import json,re
from dump import *
OUT='/home/user/rift-pulse/against-the-storm/data/'
t=open('planner.txt').read()
i=t.find('{"data":{"goods":'); d,_=json.JSONDecoder().raw_decode(t[i:]); d=d['data']
opts=d['options']
def res(v):
    while isinstance(v,str) and v.startswith('$') and ':data:' in v:
        cur=d
        rest=v.split(':data:',1)[1]
        # ids contain no ':' 
        for k in rest.split(':'): cur=cur[int(k)] if isinstance(cur,list) else cur[k]
        v=cur
    return v
disp2int={}
allb={}
for f in ('WorkshopTypes','FarmTypes','InstitutionTypes','GathererHutTypes','MineTypes','FishingHutTypes','RainCatcherTypes'):
    for r in parse(f):
        dn=r['desc'].split(' - ')[0]; allb[r['name']]=(dn,f,r); disp2int.setdefault(dn,r['name'])
rec={}
for g,os in opts.items():
    for o in res(os):
        o=res(o); b=res(o['building'])
        if isinstance(b.get('via'),dict): continue
        n=disp2int.get(b['name'])
        if not n: continue
        gr=re.search(r'\d',str(o.get('gradeLabel') or '')); gr=int(gr[0]) if gr else 0
        slots=[[res(x)['good'] for x in res(s)] for s in res(o['slots'])]
        rec[(n,g)]=(gr,slots)
# complements from the docs (camps, farms...)
gd={r['name'].lower():r['name'] for r in parse('GoodsTypes')}
for n,(dn,f,r) in allb.items():
    for q,gr in re.findall(r'(\[[a-z ]+\] [A-Za-z ]+?)\(grade(\d)\)',r['desc']):
        g=next((v for k,v in sorted(gd.items(),key=lambda x:-len(x[0])) if q.lower().startswith(k)),None)
        if g and (n,g) not in rec: rec[(n,g)]=(int(gr),[])
with open(OUT+'recipes.tsv','w') as f:
    f.write('# batiment\tproduit\tetoiles\tingredients (; = emplacements, , = au choix)\n')
    for (n,g),(gr,s) in sorted(rec.items()): f.write(f"{n}\t{g}\t{gr}\t{';'.join(','.join(x) for x in s)}\n")
SV=['Leisure','Education','Luxury','Religion','Treatment','Brawling']
with open(OUT+'buildings.tsv','w') as f:
    f.write('# batiment\tnom anglais\ttype\tspecialites\tservices\n')
    for n,(dn,ty,r) in sorted(allb.items()):
        sv=''
        if ty=='InstitutionTypes':
            m=re.search(r'need for:(.*?)Passive',re.sub(r'"[^"]*"','',r['desc'])); sv=','.join(s for s in SV if m and s in m[1])
        f.write(f"{n}\t{dn}\t{ty[:-5]}\t{','.join(x for x in re.split(', ?',r.get('tags','')) if x and x!='FoxesCooperation')}\t{sv}\n")
print(len(rec),len(allb)); 
miss=[n for n in allb if not any(k[0]==n for k in rec)]; print('sans recette',miss)

# ---- effects
T={
92:"Mist Piercers;Protected Trade;Smuggler's Visit;Baptism of Fire;Exploration Expedition;Safe Haven;Rebellious Spirit;Summoned Smuggler (Stormforged)",
84:"Ancient Pact;Prosperous Settlement;Silent Looting;Zhorg's Secret Ingredient;No Quality Control;Firekeeper's Prayer;Calming the Forest;Export Specialization;Trade Hub;Prosperous Archaeology;Master Blueprint;Ancient Practices",
76:"Cheap Construction;Rooty Ground;Lost Supplies;Survivor Bonding;Without Restrictions;Worker's Rations;Generous Rations;Family Gratitude;Stormwalker Tax;Friendly Relations;Peasant Supplies;Prayer Book;Burnt to a Crisp;Frequent Caravans;Steel Axes;Woodcutter's Prayer;Old Fedora Hat;Bed and Breakfast;Aura of Peace;Long Live the Queen;Vitality;Exploration Contract;Woodcutter's Song;Secret Firekeeper Techniques;Contraband;The Guild's Welfare;Calming Water;Tightened Belt",
68:"Over-Diligent Woodworkers;Crowded Houses;Hidden from the Queen;Small Distillery;Improvised Tools;Woodpecker Technique;Generous Gifts;Trade Negotiations;Reinforced Axes;Root Delivery Line;Grain Delivery Line;Clay Delivery Line;Sahilda's Secret Cookbook;Hidden Reward;Hunter-Gatherers;Lost in the Wilds;Overzealous Architects;Frequent Patrols;Free Samples;Copper Extractor;Settler's Luck;Resource Hub;Ways of the Forest;Specialized Workwear;Dual Carriage System;Diligence;Royal Guard Training;Spiced Ale;Furniture;Deep Pockets;Luxury Tax;Gathering Tools;Consecrated Scrolls;Firelink Ritual;Work Safety Guide;Flame Amulets;Storm Shield;Friends of the Forest;Obsidian Tools;Rainpunk Shredder;Crystal Cathode;Scientific Grant;Saturated Air;Carpenter's Tools",
60:"Back to Nature;Rich Glades;Royal Subsidy;Counterfeit Amber;Lumber Tax;Fiber Delivery Line;Trade Contract;Beneficial Agreement;Trade Logs;Market Shift Plan;Export Contract;Meat Specialization;Fungal Guide;Grain Bags;Salvaging Tools;From the Ashes;Respected Business Partner;Local Taxes;Golden Marrow;Cooking Steam;Well-Rested Workers;Prayers;Carved in Stone;Farsight;Grubbing Tools;Archaeological Tools;Firekeeper Letters;Steel Focus;Hauling Cart;Settlement Map;Travel Rations;Viceroy's Survival Guide;Stormwalker Training;Hidden Mystery;Force of Nature;Decryption;Dedication;Royal Mining Operation;Gathering Knowledge;Enriched Amber;Badge of Courage;Queen's Sailors;Long Term Contract;Quick Deliveries;Exploration Training;Economic Migration;City of Wonders;Escaping the Shadows",
50:"Mushroom Seedlings;Urban Planning;Alarm Bells;Queen's Gift;Forge Trip Hammer;Filling Dish;Vineyard Town;Tea Specialization;Religious Settlement;Training Grounds;Spices;Driving Water;Biscuit Diet;Bread Peels;Metallurgic Proficiency;Orderly Storage;Ale and Hearty;Full Stock;Desperate Prayers;Forbidden Tools;Mark of the Sealed Ones;Strength in Numbers;Spirit of Cooperation;Enhanced Blueprints;Light as a Feather;Guild Catalogue;Drying Boards;Working Hard and Smart;Quick Planting;Quick Harvest;Fertilizer;Fertile Grounds;Value Added Tax;Tight Packaging;Firekeeper's Armor;Obsidian Runestone;Ancient Stabilizer;Rainpunk Noria;Advanced Fuel;Secure Perimeter;Seasonal Crops;Groundwater Extraction;Wide Nets;Lucky Charm;Royal Permit",
38:"Ancient Strength;Bone Tools;Blood Price Contract;Cannibalism;Seized Inheritance;Small Altar Box;Overexploitation;Fiery Wrath;Blight Filter;Moss Broccoli Seeds;Steel Mattocks;Surprise Child;Chicken or Egg?;Crowded Caravan;Obsidian Sickles;Seed Pouch;Reinforced Stoves;Makeshift Water Tank;Shovels;Builder's Pack;Farmer's Pack;Scout's Pack;Light Timber;Safety Ropes;Rain Pumps;Flavour Enhancer;Trade Pack Instructions;Better Packaging;Barrel Schematics;Biscuit Recipes;Natural Filtration;Sloppy Woodcutting;Fish Scraps;Repurposed Bait;Blight Extractor;Festering Wounds;Scientific Agreement;Haste Makes Waste;Workstation Upgrade;Worker Mobilization",
22:"Deserted Caravans;Growth Medium;Blightrot Pruner;Overtime;Unwelcoming Region",
}
# negative effects never rated as good
base={}
for sc,l in T.items():
    for n in l.split(';'): base[n.strip()]=sc
needs={'religion':'Religion','leisure':'Leisure','luxury':'Luxury','education':'Education','brawling':'Brawling','treatment':'Treatment'}
races={'Beaver':'Beaver','Fox':'Foxes','Frog':'Frog','Harp':'Harpy','Human':'Human','Lizard':'Lizard','Bat':'Bat'}
bd={dn:n for n,(dn,_,_) in allb.items()}
used=set(); rows=[]
for r in parse('EffectTypes'):
    ty=r['type']
    if ' - ' not in r['desc']: continue
    dn,de=r['desc'].split(' - ',1); sf=dn.endswith('(Stormforged)'); k=dn.replace(' (Stormforged)','')
    b=base.get(dn,base.get(k)); 
    if b is None and ty not in('GoodsRawProductionEffectModel','GoodsPerMinEffectModel','BuildingProductionEffectModel','NewcomersRaceBonusEffectModel','HookedEffectModel','WorkplacePerkEffectModel'): continue
    if b is None and ty=='HookedEffectModel' and (r['name'].startswith(('[SE]','SE ','TEST','[Altar]','[WE]','[BIOME]')) and not sf or 'child' in r['name'] or 'hard' in r['name'] or 'Holder' in r['name']): continue
    used.add(k)
    if b is None: b={'GoodsPerMinEffectModel':62,'GoodsRawProductionEffectModel':50,'BuildingProductionEffectModel':46,'NewcomersRaceBonusEffectModel':52,'WorkplacePerkEffectModel':42}.get(ty,50)
    if ty=='GoodsRawProductionEffectModel':
        m=re.search(r'([+-]\d+)',de) ; 
        if m and int(m[1])<0: b=15
        if m and int(m[1])>=2: b+=5
    if sf: b=min(97,b+8)
    de=re.sub(r' ?\(from gathering[^)]*\)','',de)
    G=lambda s:[gd[x] for x in re.findall(r'"([^"]+)"',s) if x in gd]
    c=[]
    m=re.search(r'for every (?:[\d.]+ )?(?:units of )?((?:"[^"]+"[^"]*?(?:, |and )?)+)(produced|used|gathered)',de)
    if m: c+=['src:'+g for g in G(m[1])]
    m=re.search(r'([Gg]ain|[Rr]eceive|[Gg]et) (?:[+\d.]+ )((?:"[^"]+" [A-Z][A-Za-z ]*(?:and \d+ )?)+)',de)
    if m and 'esolve for' not in m[2]: c+=['gain:'+g for g in G(m[2])]
    if ty=='GoodsRawProductionEffectModel': c+=[x for g in G(de)[:1] for x in('src:'+g,)]
    if ty=='GoodsPerMinEffectModel': c+=['gain:'+g for g in G(de)[:1]]
    m=re.search(r'([A-Z][a-z]+) [Pp]roduction increases by \+1 every',de)
    if m: c+=['src:'+g for g in gd.values() if g.endswith('] '+m[1])]
    m=re.search(r'goods produced in the ([A-Z][A-Za-z\' ]+)\.',de) or re.search(r'^\W*.*?([A-Z][a-z]+) production is \d+% quicker',de)
    if m and m[1] in bd: c.append('bld:'+bd[m[1]])
    low=de.lower()
    for w,n in needs.items():
        if re.search(r'need for (?:\S+ )?'+w+r'|'+w+r' need|effect of '+w,low): c.append('need:'+n)
    for w,n in races.items():
        if re.search(r'\b'+w+r'(s|y|ies|es)?\b',de) and not re.search('Gain (1|one) '+w,de): c.append('race:'+n)
    if 'rain engine' in low or 'units of water' in low: c.append('engine')
    if re.search(r'fertile soil|farm|planting|harvesting crops|harvesting are',low): c.append('farm')
    if 'gathering camp' in low or 'gathering node' in low: c.append('camp')
    if re.search(r'hostility (is |gained )?(reduced|decreased|lowered)|(lowers|reduces|decreases) (the )?(forest.s )?hostility|hostility from .* (is|are) (lowered|decreased)|‑\d+ hostility|decreases the forest',low): c.append('hostility')
    if re.search(r'impatience (grows|is growing|by -)|lowers impatience|impatience grows \d+% slower',low) and '500%' not in low: c.append('impatience')
    if re.search(r'trade route|sell goods|goods sold|trader',low): c.append('trade')
    m=re.search(r'lose all stored (\w+)',low)
    if m: c.append('lose:'+m[1])
    if re.search(r'(dies|die) or leaves?|leaves? or (dies|die)|villagers? die',low): c.append('death')
    if re.search(r'for every|every time|each time|for each|increases by \+1 every',low): c.append('scale')
    if 'glade event' in low or 'discover a new glade' in low or 'discovered glade' in low: c.append('glade')
    rows.append((r['name'],b,'|'.join(dict.fromkeys(c)),dn))
print('introuvables:',[n for n in base if n not in used and n not in {x[3] for x in rows}])
with open(OUT+'effects.tsv','w') as f:
    f.write('# effet (nom interne)\tnote de base 0-100\tconditions\tnom anglais\n')
    for r in sorted(rows): f.write('\t'.join(map(str,r))+'\n')
print(len(rows)); from collections import Counter; print(Counter(x.split(':')[0] for r in rows for x in r[2].split('|')))
for n in ("Protected Trade","Vineyard Town","Lost Supplies","Zhorg's Secret Ingredient","Local Taxes","Firelink Ritual","Grain Bags","Back to Nature","Bigger Barrels","Grain Delivery Line","Obsidian Tools","Calming Water","Harpy Friendship","Woodcutter's Prayer","Meat Specialization","Exploration Contract","Consecrated Scrolls","Flame Amulets"): print([r for r in rows if r[3]==n])
