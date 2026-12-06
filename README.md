# SimRacing (Le Mans Ultimate)

> **English summary** – A second-screen race dashboard for *Le Mans Ultimate* that runs in a
> tablet/phone browser. It reads the game's official shared memory (read-only, no game files are
> modified) and shows: live timing & delta, a learned track map with sector flags and every car's
> racing line, a 3D speed "wall", corner-by-corner analysis against your best lap, a live coach
> (per-corner tips while driving), car balance (understeer/oversteer) with setup suggestions, fuel/VE &
> tyre strategy, an F1-style G-force meter, touch buttons (via vJoy) and a lap log. Friends can
> watch live through a free Cloudflare quick tunnel – no install needed on their side. Every session is
> recorded automatically and can be replayed later on the tablet (all tabs work in replay).
> Windows + Python 3 (standard library only). The UI is available in **English and Hungarian**
> (EN/HU button in the top bar; defaults to the browser language). The docs are in Hungarian.

## Letöltés / Download
**[Legfrissebb kiadás / Latest release](https://github.com/monervana/lmu-tablet/releases/latest)** –
`LMU_Tablet_<verzió>_windows_x64.zip`: kicsomagolás után az **LMU_Tablet.exe** indítja, Pythont nem
kell telepíteni. / Extract and run **LMU_Tablet.exe** – no Python install needed.

- Első indításkor a Windows SmartScreen figyelmeztethet (nincs digitális aláírás): *További
  információ → Futtatás mindenképp*. / SmartScreen may warn: *More info → Run anyway*.
- A tűzfal kérdésére engedélyezd a **magánhálózatot**, különben a tablet nem éri el a gépet. /
  Allow **private networks** in the firewall prompt.
- A PC-n megnyíló ablak mutatja a címet – ezt kell megnyitni a tableten, ugyanazon a Wi-Fin. /
  Open the address shown on the PC on your tablet (same Wi-Fi).

## Követelmények
- Windows, Python 3.10+ (csak az alapkönyvtár kell, `pip install` nincs).
- Le Mans Ultimate (a beépített shared memory-t olvassa, csak olvasás).
- Érintőgombokhoz / MIDI-hez: vJoy meghajtó.
- Megosztáshoz: `cloudflared.exe` a `tablet\` mappába (a Cloudflare hivatalos kiadásai
  közül, a GitHubon: `cloudflare/cloudflared` → Releases → `cloudflared-windows-amd64.exe`,
  átnevezve). Nincs a repóban.

Két külön program, mindkettő dupla kattintással indul:

| Indító | Mire való | Mappa |
|---|---|---|
| `LMU_Tablet.pyw` | Verseny-kijelző a tabletre + érintőgombok (vJoy) | `tablet\` |
| `MIDI_kontroller.pyw` | AKAI MPK Mini tekerők/padek → vJoy gombok | `midi\` |

Egyszerre csak az egyik használja a vJoy-t (a második „foglalt” hibát kap).

## LMU Tablet
- Nyelv: magyar / angol – a felső sáv EN/HU gombjával, böngészőnként megjegyzi (alapból a
  böngésző nyelve; a PC-s ablakban is van ilyen gomb). Szótár: `tablet\web\i18n.js`.
- Indítás után a PC-n megnyílik egy kis ablak a címmel; ezt kell megnyitni a tablet
  Chrome-jában: `http://<PC IP>:8397/`. Játék nélküli próba: `...:8397/?demo`.
- Fülek: Verseny, Térkép, 3D, Elemzés, Görbék, Stratégia, Gumi & pálya, G-erő, Gombok, Napló. A figyelmeztetések
  (sárga, safety car, kék zászló, gyorsabb osztály mögötted, box kérve) minden fülön látszanak.
- Térkép fül: a pályát a mezőny mozgásából rajzolja fel (első alkalommal kb. egy kör),
  és pályánként elmenti (`tablet\palyak\`); a sárga szektor villogva kiemelődik.
  Ha a térkép el van forgatva/tükrözve a játékhoz képest: Forgatás / Tükrözés gomb.
  Az aszfaltsáv szélességét a forgalomból tanulja (1-2 kör). „Követő nézet”: a saját autó
  középen, nagyítva, menetiránnyal felfelé; az autók 5 mp-es nyomot húznak, így látszik az íválasztás.
- 3D fül: a pálya térben (valós magassággal, nagyítható), felette a sebesség-fal: a mostani
  köröd élőben épül, a lila vonal a legjobb (vagy az előző) köröd sebessége. Színezés sebesség
  vagy „gyorsabb / lassabb” szerint. Húzás = forgatás, csippentés/görgő = nagyítás.
- Elemzés fül: kanyaronként összeveti az előző (vagy az épp futó) köröd a legjobb érvényes
  köröddel: idő ±, fékpont, csúcsponti sebesség, teljes gáz pontja, és röviden, hogy mi történt.
  A pálya az időveszteség szerint színeződik (zöld gyorsabb, piros lassabb). A kanyarokat az első
  érvényes saját körödből ismeri fel és pályánként menti; „Pálya újratanulása” ezt is újrakezdi.
- **Élő edző** (Verseny fül, a delta alatt): a következő kanyar előtt megmondja, mit csinálj másképp
  az előző körödben abban a kanyarban történtek alapján (fékpont, csúcsponti sebesség, teljes gáz – a
  legjobb körödhöz mérve); a kanyar után azonnal visszajelez (± idő és ok); a kör végén megmutatja a két
  legnagyobb veszteséget. Egy érvényes kör után indul; koppintással ki-/bekapcsolható.
- **Egyensúly & beállítás** (Elemzés fül, második nézet): kanyaronként és kanyarfázisonként (bemenet
  fékezve, közép, kijárat gázon) mutatja, alul- (AK) vagy túlkormányzott (TK) az autó. Mérése: az első és
  a hátsó kerekek átlagos csúszási szögének különbsége, 0,5 G feletti kanyarokban. Ebből konkrét
  javaslatot ad (autóban: BB, TC, stabilizátorok a mostani értékekkel; garázsban; vezetésben), és a
  **beállítás-változatok** táblában összeveti, melyik beállítással voltál gyorsabb ebben a sessionben.
- Session vége és menü: a futam végét (és a garázsba / menübe lépést) felismeri, lezárja a felvételt, és a
  kijelzőn összefoglalót mutat (helyezés, legjobb kör, gyors linkek az elemzéshez és a visszajátszáshoz).
  Indításkor, amíg nincs adat, a „Várakozás az LMU-ra…” lap a legutóbbi felvételt és a demót kínálja.
- Gombok: `tablet\gombok.ini` (vJoy-sorszámok; a PC-s ablakban „Szerkesztés” / „Újratöltés”).
- Körnapló: `naplo\*.csv` (magyar Excelben közvetlenül nyílik; körönként a beállítások – BB, TC, stabilizátorok –
  és az autó egyensúlya is).
- Képernyő ébren tartása akkuról: a tableten `chrome://flags` →
  „Insecure origins treated as secure” → `http://<PC IP>:8397` → Enabled → Relaunch.
  Utána teljes képernyőn (⛶) a kijelző nem alszik el.

## Görbék fül (telemetria-elemzés)
- Két tetszőleges kör egymáson a pálya mentén: sebesség, időkülönbség, gáz, fék (ABS/TC jelöléssel),
  fokozat, kormány. „A” és „B” kör választható az aktuális sessionből vagy ugyanazon a pályán készült
  korábbi felvételekből (pl. a csapattársad felvételéből is, ha átküldi a fájlt).
- Kanyargombok (K1…) a nagyításhoz; koppintás / húzás a görbéken: kurzor, értékek, a minitérképen a két kör íve.
- G-G diagram és **vezetési szokások** kanyaronként: gurulás (se gáz, se fék), ABS, TC, gázelvétel a
  kijáraton, fékelengedés jellege (trail braking), csúcssebesség, legkisebb fokozat, átlagos G – a B körhöz mérve.
- A program minden kör végén elmenti a kör teljes görbéjét (4 m-enként); a korábbi felvételekből a
  10 Hz-es adatokból áll vissza (kormány és ív nélkül).

## Felvételek és visszajátszás
- A program minden sessiont magától felvesz (pálya + autó + session szerint külön fájlba,
  csak a játékban töltött időt): `tablet\felvetelek\*.lmurec` (tömörített; 30 perc kb. 5–8 MB).
  A session végén (vagy ha 20 mp-nél tovább a menüben vagy) a felvétel szünetel / lezárul.
- Visszanézés a tableten: Napló fül → Felvételek → ▶ Visszajátszás. Alul lejátszósáv
  (szünet, 0.5×–16×, idővonal a körök jelölésével, „● Élő” vissza az élő adathoz).
  Visszajátszásban minden fül működik: térkép, 3D, elemzés, stratégia, gumik, napló.
- A régi felvételeket nem törli magától; a mappából bármikor törölhetők.

## Megosztás a haveroknak (Discord)
- A PC-s ablakban „Megosztás indítása”: pár másodperc múlva megjelenik egy
  `https://….trycloudflare.com/v/<titkos-kód>/` link – ezt kell elküldeni.
- A nézőknek semmit nem kell telepíteniük, csak megnyitják böngészőben; ugyanazokat a
  füleket látják, de **gombok nélkül** (csak olvasás). Ingyenes, fiók nem kell.
- Minden indításnál új link; az „Új link” gomb azonnal érvényteleníti a régit.
- A Cloudflare ingyenes gyors alagútja tesztelésre való, üzemidő-garancia nélkül.
- Működés: `tablet\cloudflared.exe` (hivatalos Cloudflare program, 2026.10.7, SHA256
  ellenőrizve) ↔ a gépen belüli nézői szerver (127.0.0.1:8398, csak a titkos kóddal).

## Mappák
- `tablet\` – `main.py` (indítás, PC-s ablak), `telemetria.py` (LMU shared memory, stratégia,
  webszerver), `gombok.py` + `gombok.ini` (vJoy), `nezo.py` (nézői szerver + Cloudflare alagút), `palya.py` (pályatérkép),
  `elemzes.py` (kanyarelemzés), `felvetel.py` (felvétel és visszajátszás),
  `web\` (a tablet felülete), `pc\` (a PC-s ablak)
- `midi\` – a MIDI kontroller programja és beállításai (`beallitasok.ini`), `midi_figyelo.bat`
- `naplo\` – körnaplók és `zaszlo_debug.txt` (nincs verziókövetésben)
- `_regi\` – archívum (nincs verziókövetésben)

## Kiadás készítése (fejlesztőknek)
A Windows-csomagot a GitHub Actions építi (`.github/workflows/release.yml` → `tools/build_release.ps1`):
beágyazott Python (python.org embeddable), a program, `LMU_Tablet.exe` / `MIDI_kontroller.exe` indító
(`tools/launcher.cs`) és a `cloudflared.exe` (hivatalos kiadás, SHA256-tal ellenőrizve). Építés közben
egy próbaindítás is lefut demó-adattal. Új kiadás:

```
git tag v1.0.0
git push origin v1.0.0
```

## Licenc
MIT – lásd `LICENSE`.
