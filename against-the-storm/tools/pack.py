"""Vérifie que les trois numéros de version concordent, puis crée dist/ : zip, DLL et version.txt."""
import hashlib, json, pathlib, re, shutil, zipfile
R = pathlib.Path(__file__).resolve().parent.parent
v = json.loads((R / 'manifest.json').read_text(encoding='utf-8'))['version_number']
others = {re.search(r'Version = "([\d.]+)"', (R / 'src/Plugin.cs').read_text(encoding='utf-8'))[1],
          re.search(r'<Version>([\d.]+)<', (R / 'StormAdvisor.csproj').read_text(encoding='utf-8'))[1]}
assert others == {v}, f'versions différentes : manifest {v}, autres {others}'
dll = R / 'bin/Release/netstandard2.0/StormAdvisor.dll'
D = R / 'dist'
shutil.rmtree(D, ignore_errors=True); D.mkdir()
shutil.copy(dll, D)
(D / 'version.txt').write_text(f'{v} {hashlib.sha256(dll.read_bytes()).hexdigest()}\n')
with zipfile.ZipFile(D / f'StormAdvisor-{v}.zip', 'w', zipfile.ZIP_DEFLATED) as z:
    for f in ('README.md', 'manifest.json', 'icon.png'): z.write(R / f, f)
    z.write(dll, 'plugins/StormAdvisor.dll')
print(v)
