# Windowsos kiadas-csomag epitese (a GitHub Actions futtatja: .github/workflows/release.yml).
# Eredmeny: dist\LMU_Tablet_<verzio>_windows_x64.zip - kicsomagolas utan telepites nelkul indul:
#   beagyazott Python (python.org "embeddable"), a program, LMU_Tablet.exe / MIDI_kontroller.exe
#   indito, es a cloudflared.exe a megosztashoz (hivatalos kiadas, SHA256-tal ellenorizve).
param(
    [string]$Version = "dev",
    [string]$CloudflaredVersion = "2026.10.7",
    [string]$CloudflaredSha256 = "2493dbc168923bb3e59e5e7716f71deced92992eea9acd6e9d74f84ac7751343"
)
$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"      # az Invoke-WebRequest igy sokkal gyorsabb

$Root = Split-Path -Parent $PSScriptRoot
$Dist = Join-Path $Root "dist"
$Name = "LMU_Tablet_${Version}_windows_x64"
$Stage = Join-Path $Dist $Name
if (Test-Path $Dist) { Remove-Item $Dist -Recurse -Force }
New-Item -ItemType Directory -Path $Stage | Out-Null

function Clean-Stage {
    Get-ChildItem $Stage -Recurse -Directory -Filter "__pycache__" | Remove-Item -Recurse -Force
    foreach ($x in "tablet\palyak", "tablet\felvetelek", "tablet\hiba.log", "midi\hiba.log", "naplo") {
        $p = Join-Path $Stage $x
        if (Test-Path $p) { Remove-Item $p -Recurse -Force }
    }
}

# --- 1) a program (forrasbol)
Write-Host "== program fajlok"
foreach ($f in "LMU_Tablet.pyw", "MIDI_kontroller.pyw", "README.md", "LICENSE") {
    Copy-Item (Join-Path $Root $f) $Stage
}
foreach ($d in "tablet", "midi") {
    Copy-Item (Join-Path $Root $d) (Join-Path $Stage $d) -Recurse
}
Clean-Stage
Set-Content -Path (Join-Path $Stage "tablet\VERSION") -Value $Version -NoNewline -Encoding ascii

# --- 2) beagyazott Python (ugyanaz a verzio, mint amit a setup-python adott)
$PyVer = (& python -c "import platform; print(platform.python_version())").Trim()
Write-Host "== Python $PyVer embeddable"
$PyZip = Join-Path $Dist "python-embed.zip"
Invoke-WebRequest "https://www.python.org/ftp/python/$PyVer/python-$PyVer-embed-amd64.zip" -OutFile $PyZip
Expand-Archive $PyZip -DestinationPath (Join-Path $Stage "python")
Remove-Item $PyZip

# --- 3) cloudflared (a megosztashoz), ellenorzott hash-sel
Write-Host "== cloudflared $CloudflaredVersion"
$Cf = Join-Path $Stage "tablet\cloudflared.exe"
Invoke-WebRequest "https://github.com/cloudflare/cloudflared/releases/download/$CloudflaredVersion/cloudflared-windows-amd64.exe" -OutFile $Cf
$Hash = (Get-FileHash $Cf -Algorithm SHA256).Hash.ToLower()
if ($Hash -ne $CloudflaredSha256.ToLower()) { throw "cloudflared SHA256 nem egyezik: $Hash" }

# --- 4) inditok (.exe, konzolablak nelkul) - a Windows beepitett .NET Framework forditojaval
Write-Host "== inditok"
$Csc = Join-Path $env:WINDIR "Microsoft.NET\Framework64\v4.0.30319\csc.exe"
$Src = Join-Path $PSScriptRoot "launcher.cs"
& $Csc /nologo /target:winexe /define:TABLET /reference:System.Windows.Forms.dll "/out:$(Join-Path $Stage 'LMU_Tablet.exe')" $Src
if ($LASTEXITCODE -ne 0) { throw "csc: LMU_Tablet.exe" }
& $Csc /nologo /target:winexe /reference:System.Windows.Forms.dll "/out:$(Join-Path $Stage 'MIDI_kontroller.exe')" $Src
if ($LASTEXITCODE -ne 0) { throw "csc: MIDI_kontroller.exe" }

# --- 5) harmadik feles licencek
@"
LMU Tablet - third-party components / harmadik feles osszetevok

python\  Python $PyVer embeddable package (https://www.python.org)
         License: Python Software Foundation License - see python\LICENSE.txt

tablet\cloudflared.exe  cloudflared $CloudflaredVersion by Cloudflare, Inc.
         https://github.com/cloudflare/cloudflared
         License: Apache License 2.0 - https://www.apache.org/licenses/LICENSE-2.0
         SHA256: $CloudflaredSha256
"@ | Set-Content -Path (Join-Path $Stage "THIRD_PARTY_NOTICES.txt") -Encoding utf8

# --- 6) probainditas a beagyazott Pythonnal: minden modul betoltheto, a szerver demo-adattal valaszol
Write-Host "== probainditas"
$Smoke = Join-Path $Dist "smoke.py"
@'
import json, os, sys, time, urllib.request
root = sys.argv[1]
here = os.path.join(root, "tablet")
sys.path.insert(0, here)
os.chdir(here)
import elemzes, felvetel, gombok, main, nezo, palya, telemetria  # noqa: F401
import py_compile
for d in ("tablet", "midi"):
    for f in os.listdir(os.path.join(root, d)):
        if f.endswith(".py"):
            py_compile.compile(os.path.join(root, d, f), doraise=True)
tel = telemetria.Telemetry(reader=telemetria.FakeReader(speed=6), demo=True)
tel.start(port=8399)
time.sleep(4)
html = urllib.request.urlopen("http://127.0.0.1:8399/", timeout=10).read().decode("utf-8")
assert "i18n.js" in html and "felvetel.js" in html, "index.html hianyos"
for js in ("core.js", "i18n.js", "map.js", "elemzes.js", "felvetel.js"):
    assert urllib.request.urlopen("http://127.0.0.1:8399/" + js, timeout=10).status == 200, js
r = urllib.request.urlopen("http://127.0.0.1:8399/stream", timeout=10)
types, t0 = set(), time.time()
while time.time() - t0 < 15 and not {"slow", "tel", "laps"} <= types:
    line = r.readline().decode("utf-8")
    if line.startswith("data: "):
        types.add(json.loads(line[6:])["t"])
assert {"slow", "tel", "laps"} <= types, types
print("OK", sorted(types))
os._exit(0)
'@ | Set-Content -Path $Smoke -Encoding utf8
& (Join-Path $Stage "python\python.exe") $Smoke $Stage
if ($LASTEXITCODE -ne 0) { throw "a probainditas nem sikerult" }
Remove-Item $Smoke
Clean-Stage

# --- 7) zip + kiadasi jegyzet
Write-Host "== zip"
$Zip = Join-Path $Dist "$Name.zip"
Compress-Archive -Path $Stage -DestinationPath $Zip -CompressionLevel Optimal
$Size = [math]::Round((Get-Item $Zip).Length / 1MB, 1)
@"
## Letöltés és indítás (Windows)

1. Töltsd le a **$Name.zip** fájlt ($Size MB), és csomagold ki bárhová (pl. Dokumentumok).
2. Indítsd el a **LMU_Tablet.exe**-t. A Windows SmartScreen az első indításkor figyelmeztethet (nincs digitális aláírás): *További információ → Futtatás mindenképp*.
3. A tűzfal kérdésére engedélyezd a **magánhálózatot** – enélkül a tablet nem éri el a gépet.
4. A PC-n megnyíló kis ablakban látod a címet (pl. ``http://192.168.1.10:8397/``) – ezt nyisd meg a tableten/telefonon, ugyanazon a Wi-Fin.

Pythont nem kell telepíteni, a csomag mindent tartalmaz. Érintőgombokhoz (opcionális) a vJoy meghajtó kell. Részletek: README.

## Download and run (Windows)

1. Download **$Name.zip** ($Size MB) and extract it anywhere (e.g. Documents).
2. Run **LMU_Tablet.exe**. Windows SmartScreen may warn on first start (the app is not code-signed): *More info → Run anyway*.
3. When the firewall asks, allow **private networks** – otherwise the tablet can't reach the PC.
4. The small window on the PC shows the address (e.g. ``http://192.168.1.10:8397/``) – open it on your tablet/phone on the same Wi-Fi.

No Python install needed – everything is included. Touch buttons (optional) need the vJoy driver. The UI is available in English (EN button, top right).

Python $PyVer · cloudflared $CloudflaredVersion
"@ | Set-Content -Path (Join-Path $Dist "RELEASE_NOTES.md") -Encoding utf8
Write-Host "== kesz: $Zip ($Size MB)"
