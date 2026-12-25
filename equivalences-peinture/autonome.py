"""Assemble appli.html : toute l'appli en un seul fichier, à télécharger ou à envoyer."""
from pathlib import Path
D = Path(__file__).resolve().parent
read = lambda f: (D / f).read_text(encoding="utf-8")
html = read("index.html")
html = "\n".join(l for l in html.split("\n") if 'rel="manifest"' not in l)  # inutile dans un fichier seul
for f in ("paints.js", "app.js"):
    tag = f'<script src="{f}"></script>'
    code = read(f)
    assert html.count(tag) == 1 and "</script" not in code.lower()
    html = html.replace(tag, "<script>\n" + code + "</script>")
html = html.replace("</body>", "<!--\n" + read("LICENCES-DONNEES.txt").replace("--", "- -") + "\n-->\n</body>")
(D / "appli.html").write_text(html, encoding="utf-8")
