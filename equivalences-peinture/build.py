"""Construit paints.js à partir de deux paquets npm sous licence MIT.

usage : python3 -I build.py <miniature-paints/data> <minipainter/data>
"""
import json, re, sys, unicodedata
from pathlib import Path

A, B = Path(sys.argv[1]), Path(sys.argv[2])
HERE = Path(__file__).resolve().parent

def norm(s):
    s = unicodedata.normalize("NFD", s.replace("’", "'"))
    s = "".join(c for c in s if not unicodedata.combining(c)).lower()
    return re.sub(r"[^a-z0-9]+", " ", s.replace("'", "")).strip()

def refs(prefix, text):
    out = {}
    for line in text.strip().splitlines():
        code, names = line.split(" ", 1)
        for n in names.split("|"):
            out.setdefault(norm(n), []).append(prefix + code)
    return out

R = json.loads((HERE / "references.json").read_text())
REF = {k: refs(v["prefixe"], v["liste"]) for k, v in R.items()}

# fichier -> (marque affichée, {gamme source: gamme affichée} ou None = toutes)
FILES = {
    "CitadelColour": "Citadel", "CitadelClassic": "Citadel (anciens pots)", "Vallejo": "Vallejo",
    "ArmyPainter": "Army Painter", "AK": "AK Interactive", "Scale75": "Scale75", "Monument": "Pro Acryl",
    "Tamiya": "Tamiya", "Mig": "Ammo Mig", "Reaper": "Reaper", "P3": "P3 Formula",
    "GreenStuffWorld": "Green Stuff World", "KimeraKolors": "Kimera Kolors", "Humbrol": "Humbrol",
    "Revell": "Revell", "Italeri": "Italeri", "CoatDArmes": "Coat d'Arms", "Foundry": "Foundry",
    "Warcolours": "Warcolours",
}
SKIP_SET = re.compile(r"spray|primer|arte deco|hobby paint|nolzur|undead set|underdark set|undercoat|soil works|"
                      r"gloss surface|matt surface|chameleon", re.I)
SKIP_NAME = re.compile(r"varnish|thinner|medium$|primer|flat base|semi.gloss clear|flat clear|^clear$|"
                       r"^contrast medium|ardcoat|stormshield", re.I)
METAL_SET = re.compile(r"metal(lic|n| )|metal color|liquid gold|true metallic", re.I)
METAL_NAME = re.compile(r"\b(gold|silver|bronze|copper|brass|steel|alumini?um|duraluminu?m|gun ?metal|chrome|iron|"
                        r"chain ?mail|metal|metallic|titanium|magnesium|tin|pewter|platinum)\b", re.I)
NOT_METAL = re.compile(r"\b(yellow|brown|grey|gray|green|red|flesh|skin|legion|rust|wash|tone)\b|interior steel|metal blue$", re.I)
WASH = re.compile(r"\bwash|shade|quickshade|warpaints tone|\binks?\b|inktensity|intensity|glaz|transparent", re.I)
FX_VALLEJO = {"vomit","fresh blood","thick blood","demon blood","frost","green rust","bile","acid","corrosion","rust",
              "galvanic corrosion","moss and lichen","dry rust","dried blood"}

def kind(brand, name, rng, typ=""):
    if typ == "metallic": return "m"
    if brand == "Citadel":
        if rng in ("Shade", "Glaze"): return "w"
        if rng == "Contrast": return "c"
        if rng == "Technical": return "x"
        return "o"
    if "speedpaint" in rng.lower() or rng == "One-coat paints": return "c"
    if brand == "Vallejo" and "Game" in rng and norm(name) in FX_VALLEJO: return "x"
    if WASH.search(rng) or re.search(r"\b(wash|ink|glaze)$", name, re.I) or re.match(r"(Transparent|Clear) |Smoke$", name): return "w"
    if METAL_SET.search(rng): return "m"
    if METAL_NAME.search(name) and not NOT_METAL.search(name): return "m"
    return "o"

# Trois couples de Model Color portent le même nom : la teinte les départage.
HOMONYMES = {("Model Color", h): c for h, c in {
    "#48544A": "70.867", "#6D8589": "70.904", "#75756B": "70.886", "#B4B7AC": "70.971",
    "#766D42": "70.881", "#CAD435": "70.954"}.items()}
rows, seen = [], {}
def add(brand, rng, name, hx, k, code=""):
    # La source note en blanc ou noir pur certaines teintes qu'elle ne connaît pas.
    if hx.upper() == "#FFFFFF" and not re.search(r"white|blanc", name, re.I): return
    if hx.upper() == "#000000" and not re.search(r"black|noir|dark|void", name, re.I): return
    if (rng, hx) in HOMONYMES: code = HOMONYMES[rng, hx]
    key = (brand, norm(name), rng, code if (rng, hx) in HOMONYMES else "")
    if key in seen: return
    seen[key] = 1
    rows.append([brand, rng, name.strip().lstrip("'"), hx.lstrip("#").upper(), k, code])

# Lavis et contrastes : la première source mesure la teinte diluée (Nuln Oil gris clair) ; on préfère la seconde.
fmt = json.loads((B / "overrides/product_formats.json").read_text())
KF = {"opaque_base":"o","opaque_layer":"o","drybrush":"o","wash":"w","ink":"w","contrast":"c","technical":"x","metallic":"m"}
def second(prov):
    out = []
    for p in json.loads((B / f"catalog/{prov}.json").read_text())["paints"]:
        role = p["usage_roles"][0]
        f = fmt["overrides"].get(p["id"])
        f = f.get("format") if isinstance(f, dict) else f
        k = KF.get(f) or {"shade":"w","ink":"w","contrast":"c","speedpaint":"c","technical":"x","metallic":"m"}.get(role, "o")
        out.append((p["name"], "%02X%02X%02X" % tuple(p["rgb"][c] for c in "rgb"), k, role, p["aliases"], p["usage_roles"]))
    return out
S = {"Citadel": second("citadel"), "Army Painter": second("army_painter"), "Vallejo": second("vallejo")}
better = {(b, norm(n)): h for b, l in S.items() for n, h, k, *_ in l if k in "wc"}

for f, brand in FILES.items():
    for p in json.loads((A / f"{f}.json").read_text()):
        rng, name = re.sub(r"\s+", " ", p["set"]).strip(), p["name"]
        if SKIP_SET.search(rng) or SKIP_NAME.search(name): continue
        if brand == "Tamiya" and "Acrylics" not in rng: continue
        k = kind(brand, name, rng, p["type"])
        hx = p["hex"]
        if k in "wc": hx = better.get((brand, norm(re.sub(r" Gloss$", "", name))), hx)
        code = " / ".join(REF.get(f"{brand}|{rng}", {}).get(norm(name), []))
        add(brand, rng, name, hx, k, code)

have = {(r[0], norm(r[2])) for r in rows if r[1] != "Air"}
ROLE = {"base":"Base","layer":"Layer","shade":"Shade","dry":"Dry","contrast":"Contrast","technical":"Technical"}
for n, h, k, role, al, _ in S["Citadel"]:
    if ("Citadel", norm(n)) not in have and not SKIP_NAME.search(n) and "Clear" not in n:
        add("Citadel", ROLE[role], n, h, k)
for n, h, k, role, al, _ in S["Army Painter"]:
    if role == "air" or SKIP_NAME.search(n): continue
    if role == "speedpaint": add("Army Painter", "Speedpaint", n, h, "c")
    elif ("Army Painter", norm(n)) not in have:
        add("Army Painter", "Warpaints Fanatic" if role != "metallic" else "Warpaints Fanatic", n, h, k)
new_ref = REF["Vallejo|Game Color"]
for n, h, k, role, al, roles in S["Vallejo"]:
    if SKIP_NAME.search(n): continue
    c = next((a for a in al if re.match(r"\d\d\.\d{3}$", a)), "")
    if c: add("Vallejo", "True Metallic Metal", n, h, "m", c); continue
    if ("Vallejo", norm(n)) in {(r[0], norm(r[2])) for r in rows if r[1].startswith("Game Color")}: continue
    if n in ("Negro", "Sepia", "Skin", "White", "Magenta", "Skin Wash", "Dark Turquoise") : continue
    if norm(n) in FX_VALLEJO: k = "x"
    elif k == "m" and "Gold" not in n: k = kind("Vallejo", n, "Game Color")
    elif k != "w": k = kind("Vallejo", n, "Game Color")
    add("Vallejo", "Game Color", n, h, k, " / ".join(new_ref.get(norm(n), [])))

# La version Air de Citadel porte le même nom que le pot normal : inutile de l'afficher deux fois.
base = {norm(r[2]) for r in rows if r[0] == "Citadel" and r[1] != "Air"}
rows = [r for r in rows if not (r[0] == "Citadel" and r[1] == "Air" and norm(r[2]) in base)]

# Références Citadel : d'abord dans la gamme du pot, sinon dans la seule gamme où ce nom existe.
CIT = {k.split("|")[1]: v for k, v in REF.items() if k.startswith("Citadel|")}
for r in rows:
    if r[0] != "Citadel" or r[5]: continue
    n = norm(re.sub(r"^Color of the ", "", r[2]))
    if n in CIT.get(r[1], {}): r[5] = CIT[r[1]][n][0]
    elif r[1] != "Air":
        found = [(g, m[n][0]) for g, m in CIT.items() if n in m]
        if len(found) == 1:
            print("gamme corrigée :", r[2], r[1], "->", *found[0])
            r[1], r[5] = found[0]

add("Citadel", "Contrast", "Bad Moon Yellow", "#FBAD18", "c", "29-53")  # absent des deux paquets ; teinte de lexmechanic.com
XP = json.loads((HERE / "xpress.json").read_text())
for x in XP: add("Vallejo", x["gamme"], x["nom"], x["hex"], "c", x["code"])

(HERE / "paints.js").write_text("// Généré par build.py : marque, gamme, nom, couleur, type (o opaque, m métal, w lavis, c contraste, x effet), référence\n"
    "window.PAINTS=[\n" + ",\n".join(json.dumps(r, ensure_ascii=False, separators=(",", ":")) for r in rows) + "\n];\n"
    "// Équivalent Citadel Contrast de chaque Xpress Color d'après un guide publié\n"
    "window.XPRESS=" + json.dumps({x["code"]: x["contrast"] for x in XP if x["contrast"]}, ensure_ascii=False, separators=(",", ":")) + ";\n")

from collections import Counter
print(len(rows), Counter(r[0] for r in rows))
print(Counter((r[0], r[4]) for r in rows if r[0] in ("Citadel","Vallejo","Army Painter")))
for key, m in REF.items():
    b, g = key.split("|"); names = {norm(r[2]) for r in rows if r[0] == b and r[1] == g}
    print(key, "refs sans pot:", [n for n in m if n not in names], "| pots sans ref:", sorted(names - set(m)))
