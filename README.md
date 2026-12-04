# SimRacing (Le Mans Ultimate)

Két külön program, mindkettő dupla kattintással indul:

| Indító | Mire való | Mappa |
|---|---|---|
| `LMU_Tablet.pyw` | Verseny-kijelző a tabletre + érintőgombok (vJoy) | `tablet\` |
| `MIDI_kontroller.pyw` | AKAI MPK Mini tekerők/padek → vJoy gombok | `midi\` |

Egyszerre csak az egyik használja a vJoy-t (a második „foglalt” hibát kap).

## LMU Tablet
- Indítás után a PC-n megnyílik egy kis ablak a címmel; ezt kell megnyitni a tablet
  Chrome-jában: `http://<PC IP>:8397/`. Játék nélküli próba: `...:8397/?demo`.
- Fülek: Verseny, Stratégia, Gumi & pálya, G-erő, Gombok, Napló. A figyelmeztetések
  (sárga, safety car, kék zászló, gyorsabb osztály mögötted, box kérve) minden fülön látszanak.
- Gombok: `tablet\gombok.ini` (vJoy-sorszámok; a PC-s ablakban „Szerkesztés” / „Újratöltés”).
- Körnapló: `naplo\*.csv` (magyar Excelben közvetlenül nyílik).
- Képernyő ébren tartása akkuról: a tableten `chrome://flags` →
  „Insecure origins treated as secure” → `http://<PC IP>:8397` → Enabled → Relaunch.
  Utána teljes képernyőn (⛶) a kijelző nem alszik el.

## Mappák
- `tablet\` – `main.py` (indítás, PC-s ablak), `telemetria.py` (LMU shared memory, stratégia,
  webszerver), `gombok.py` + `gombok.ini` (vJoy), `web\` (a tablet felülete), `pc\` (a PC-s ablak)
- `midi\` – a MIDI kontroller programja és beállításai (`beallitasok.ini`), `midi_figyelo.bat`
- `naplo\` – körnaplók (nincs verziókövetésben)
- `_regi\` – archívum (nincs verziókövetésben)
