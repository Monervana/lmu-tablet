"use strict";
// Nyelv (magyar / angol). A forrasnyelv a magyar: a szotar kulcsa maga a magyar szoveg.
// - T("szoveg {x}", {x: 1})  : a JS-ben keletkezo szovegek forditasa (+ {valtozok} behelyettesitese)
// - TX(szoveg)               : a szervertol erkezo kesz szovegek (allapot, naplo) forditasa mintakkal
// - I18N.apply(gyoker)       : a HTML statikus szovegeinek (es title/placeholder) cserei betolteskor
// Nyelvvaltas: I18N.setLang("en" | "hu") -> mentes, ujratoltes. Alapertelmezes: a bongeszo nyelve.

const I18N = (() => {
  const EN = {
    // ---------------------------------------------------------------- fejlec, fulek, allapot
    "LMU verseny-kijelző": "LMU race display",
    "LMU élő – néző": "LMU live – viewer",
    "LMU: kapcsolódás…": "LMU: connecting…",
    "Verseny": "Race", "Térkép": "Map", "Elemzés": "Analysis", "Stratégia": "Strategy",
    "Gumi & pálya": "Tyres & track", "G-erő": "G-force", "Gombok": "Buttons", "Napló": "Log",
    "Teljes képernyő": "Fullscreen",
    "Teljes képernyő · a kijelző nem alszik el": "Fullscreen · the display stays on",
    "Teljes képernyő (a kijelző ébren marad)": "Fullscreen (keeps the display awake)",
    "nincs kapcsolat a PC-vel": "no connection to the PC", "nincs kapcsolat": "no connection",
    "élő": "live", "szünet": "paused", "nem fut": "not running",
    "NÉZŐ · ": "VIEWER · ",
    "Nyelv": "Language",
    // ---------------------------------------------------------------- figyelmezteto savok
    "SAFETY CAR / FCY": "SAFETY CAR / FCY", "teljes pálya sárga": "full course yellow",
    "SÁRGA ZÁSZLÓ": "YELLOW FLAG", "KÉK ZÁSZLÓ": "BLUE FLAG", "engedd el a lekörözőt": "let the faster car through",
    "{cls} JÖN MÖGÖTTED": "{cls} BEHIND YOU", "{gap} mp · {name}": "{gap} s · {name}",
    "BOX KÉRVE": "PIT REQUESTED", "a következő körben kiállás": "pit stop at the end of this lap",
    "Képernyő ébren tartva (rendszer szinten)": "Screen kept awake (system level)",
    "Csak videós ébren tartás – akkuról lezárhat. Kapcsold be a Chrome flaget (lásd útmutató).":
      "Video-based keep-awake only – it may still lock on battery. Enable the Chrome flag (see the guide).",
    "Az ébren tartás nem indult el": "Keep-awake could not start",
    "Nincs kapcsolat a PC-vel": "No connection to the PC",
    // ---------------------------------------------------------------- Verseny ful
    "DELTA A LEGJOBBHOZ": "DELTA TO BEST", "KÖR –": "LAP –", "KÖR {n}": "LAP {n}",
    "MOSTANI": "CURRENT", "UTOLSÓ": "LAST", "LEGJOBB": "BEST", "OSZTÁLY": "CLASS", "ÖSSZES": "OVERALL",
    "HÁTRA": "REMAINING", "HÁTRA (IDŐ)": "REMAINING (TIME)", "HÁTRA (KÖR)": "REMAINING (LAPS)",
    "ELŐTTED": "AHEAD", "MÖGÖTTED": "BEHIND", "PÁLYAELHAGYÁS": "TRACK LIMITS",
    "RELATÍV (PÁLYÁN)": "RELATIVE (ON TRACK)", "+ előtted · − mögötted": "+ ahead · − behind",
    "SZEKTOROK": "SECTORS", "MEZŐNY": "FIELD", "Te": "You", "TE": "YOU",
    "elöl %": "front %", "MOTOR MAP": "ENGINE MAP", "MIGRÁCIÓ": "MIGRATION",
    "STAB ELÖL": "ARB FRONT", "STAB HÁTUL": "ARB REAR",
    "közelítesz": "closing in", "távolodik": "pulling away", "lehagyod": "you're pulling away", "közelít": "closing in on you",
    "{v} mp/kör · {word}": "{v} s/lap · {word}",
    "legjobb {t}": "best {t}",
    "{p} / {n} pont": "{p} / {n} points", "{p} pont": "{p} points", " · {n} büntetés": " · {n} penalties",
    "BOX · ": "PIT · ",
    // ---------------------------------------------------------------- Terkep ful
    "Pálya feltérképezése…": "Mapping the track…",
    "FELIRAT": "LABEL", "Rajtszám": "Car number", "Helyezés": "Position",
    "MUTAT": "SHOW", "Mindenki": "Everyone", "Csak az osztályom": "My class only",
    "Aszfaltsáv: tanulás alatt": "Track width: learning",
    "Aszfaltsáv: tanulás alatt (1-2 kör)": "Track width: learning (1–2 laps)",
"▦ Nyers talajadat (keréknyomok)": "▦ Raw surface data (wheel tracks)",
    "rázókő": "kerbs", "fű": "grass", "kavics": "gravel", "föld": "dirt",
    "Talaj: {x} (ahol már járt autó)": "Surface: {x} (where a car has been)", "Talaj: gyűjtés alatt": "Surface: collecting",
        "Pályahatár: a játék pályaadataiból, rögzítve ✓": "Track limits: from the game's track data, fixed ✓",
    "Pályahatár: a játék pályaadataiból (még gyűjt)": "Track limits: from the game's track data (still collecting)",
    "Aszfaltsáv: a forgalomból tanulva ✓": "Track width: learned from traffic ✓",
    "▣ Teljes pálya": "▣ Full track", "◎ Követő nézet": "◎ Follow view",
    "− Távolabb": "− Zoom out", "+ Közelebb": "+ Zoom in", "⬆ Menetirány felfelé": "⬆ Heading up",
    "⟳ Forgatás": "⟳ Rotate", "⇋ Tükrözés": "⇋ Mirror",
    "Követő nézetben az autók 5 mp-es nyomot húznak – így látszik, ki milyen ívet megy. A beállítások pályánként megmaradnak.":
      "In follow view every car leaves a 5-second trail, so you can see everyone's racing line. Settings are saved per track.",
    "↺ Pálya újratanulása": "↺ Relearn track", "Biztos? Koppints újra": "Sure? Tap again",
    "A pálya újratanulása elindult": "Track relearning started",
    "Pálya: saját tiszta körödből ✓ ({n} kör)": "Track: from your own clean lap ✓ ({n} laps)",
    "Pálya: a mezőnyből – egy tiszta saját kör pontosítja": "Track: from the field – one clean lap of yours will refine it",
    "Feltérképezés a mezőnyből: {p}%": "Mapping from the field: {p}%",
    "Várakozás az autók pozíciójára…": "Waiting for car positions…",
    "SÁRGA": "YELLOW", "ZÖLD": "GREEN", "nyers jelzés: ": "raw flag: ",
    // ---------------------------------------------------------------- 3D ful
    "SEBESSÉG-FAL": "SPEED WALL", "MOST": "NOW", "LEGJOBB KÖR": "BEST LAP", "VS LEGJOBB ITT": "VS BEST HERE",
    "A fal a mostani köröd alatt épül. A lila vonal a legjobb (fehér: az előző) köröd sebessége ugyanott.":
      "The wall builds up during your current lap. The purple line is your best lap's speed at the same spot (white: previous lap).",
    "FAL SZÍNE": "WALL COLOUR", "Sebesség": "Speed", "Gyorsabb / lassabb": "Faster / slower",
    "ÖSSZEHASONLÍTÁS": "COMPARE TO", "Legjobb kör": "Best lap", "Előző kör": "Previous lap", "Nincs": "None",
    "MAGASSÁG": "ELEVATION", "Valós": "Real", "3× nagyítva": "3× exaggerated", "6× nagyítva": "6× exaggerated",
    "FAL MAGASSÁG": "WALL HEIGHT", "Alacsony": "Low", "Közepes": "Medium", "Magas": "High",
    "⟲ Auto-forgatás": "⟲ Auto-rotate", "⌖ Alapnézet": "⌖ Reset view",
    "Húzással forgatod, csippentéssel / görgővel nagyítasz.": "Drag to rotate, pinch or scroll to zoom.",
    "gyorsabb": "faster", "lassabb": "slower",
    "A 3D nézethez előbb a pályát kell feltérképezni (Térkép fül)…": "The 3D view needs a mapped track first (Map tab)…",
    // ---------------------------------------------------------------- Elemzes ful
    "Mostani kör (élő)": "Current lap (live)", "Mostani kör": "Current lap", "eddig": "so far",
    "Kanyar": "Corner", "Idő": "Time", "Fékpont": "Braking point", "(m a csúcs előtt)": "(m before apex)",
    "Csúcs": "Apex", "Teljes gáz": "Full throttle", "(m a csúcs után)": "(m after apex)", "Mi történt": "What happened",
    "Mindent a legjobb (érvényes) körödhöz mérünk; alatta az eltérés (zöld: jobb, piros: rosszabb). Egy kanyar = a fékezés előtti egyenestől a kijárat utáni leggyorsabb pontig, így az idők összeadva a teljes köridő-különbséget adják. Koppints egy sorra: a térképen kiemelődik.":
      "Everything is compared to your best (valid) lap; the difference is shown under each value (green: better, red: worse). A corner runs from the straight before braking to the fastest point after the exit, so the corner times add up to the whole lap-time difference. Tap a row to highlight it on the map.",
    "K": "T",
    "túl későn fékeztél, emiatt lassabb lett a kanyar": "braked too late, so the corner got slower",
    "lassabb voltál a csúcsponton ({dv} km/h)": "slower at the apex ({dv} km/h)",
    "{m} m-rel korábban fékeztél": "braked {m} m earlier",
    "{m} m-rel később adtál teljes gázt": "full throttle {m} m later",
    "a kijárat / az utána következő egyenes volt lassabb": "slower on the exit / the following straight",
    "gyorsabb a csúcsponton (+{dv} km/h)": "faster at the apex (+{dv} km/h)",
    "{m} m-rel később fékeztél": "braked {m} m later",
    "{m} m-rel korábban teljes gáz": "full throttle {m} m earlier",
    "jobb kijárat / egyenes": "better exit / straight",
    "ugyanolyan, mint a legjobb": "same as your best",
    "{m} m később": "{m} m later", "{m} m korábban": "{m} m earlier",
    "Az összevetéshez egy érvényes, teljes saját kör kell (box és pályaelhagyás nélkül). Utána a következő köröd már összehasonlítható vele.":
      "The comparison needs one valid, complete lap of your own (no pit stop, no track limits). Your next lap will then be compared to it.",
    "Kanyarok felismerése… (az első érvényes körödből)": "Detecting corners… (from your first valid lap)",
    "az előző legjobb": "previous best", "a legjobb": "best",
    "Az előző köröd a legjobb köröd – a következő kör végén lesz mihez hasonlítani.":
      "Your previous lap is your best lap – there will be something to compare to at the end of the next lap.",
    "érvénytelen": "invalid", "új legjobb!": "new best!", "még nem értél ide": "not reached yet",
    "Előbb a pályát kell feltérképezni (Térkép fül)…": "Map the track first (Map tab)…",
    // ---------------------------------------------------------------- Strategia ful
    "CÉLIG": "TO THE FINISH", "Gyűjtöm az adatokat…": "Collecting data…",
    "HÁTRALÉVŐ KÖR": "LAPS LEFT", "HÁTRALÉVŐ IDŐ": "TIME LEFT", "ÁTLAG KÖRIDŐ": "AVG LAP TIME",
    "ÜZEMANYAG": "FUEL", "/ KÖR": "/ LAP", "ELÉG": "LASTS", "CÉLIG KELL": "NEEDED TO FINISH",
    "VIRTUAL ENERGY": "VIRTUAL ENERGY", "BOXKIÁLLÁS": "PIT STOP", "LEGKÉSŐBB": "LATEST",
    "MÉG KELL": "STILL NEEDED", "STINT HOSSZ": "STINT LENGTH", "FOGYASZTÁS KÖRÖNKÉNT": "CONSUMPTION PER LAP",
    "üzemanyag": "fuel", "box/érvénytelen": "pit/invalid",
    "{n} kör": "{n} laps", "{n}. kör": "lap {n}", "nem kell": "not needed",
    "becslés a mostani körből": "estimate from the current lap", "{n} tiszta kör átlaga": "average of {n} clean laps",
    "tankolj <b>{x} L</b>": "add <b>{x} L</b>", "VE <b>{x} %</b>": "VE <b>{x} %</b>",
    "Kiálláskor: ": "At the stop: ", " (fél kör tartalékkal)": " (with half a lap of margin)",
    "Ami előbb elfogy: <b>{x}</b>": "Runs out first: <b>{x}</b>",
    "Elég még {n} körre": "Enough for {n} more laps",
    "Nincs célidő / körszám (edzés?). A szűkebb: <b>{x}</b>.": "No time or lap limit (practice?). Limiting factor: <b>{x}</b>.",
    "Egy teljes kör után már becsül, két tiszta kör után pontos.": "Estimates after one full lap, accurate after two clean laps.",
    "{x} %/kör": "{x} %/lap", "{x} L/kör": "{x} L/lap",
    "Beérsz kiállás nélkül": "You'll make it without stopping",
    "Tartalék: <b>+{n} kör</b> ({res})": "Margin: <b>+{n} laps</b> ({res})",
    " · {res}: +{n} kör": " · {res}: +{n} laps",
    "Épphogy beérsz": "Only just makes it",
    "Tartalék csak {n} kör. Ne lépd túl: <b>{save}</b> (most {now}).": "Only {n} laps of margin. Don't exceed <b>{save}</b> (now {now}).",
    "Spórolni kell – vagy kiállás": "Save fuel – or pit",
    "Hiány: <b>{n} kör</b> {res}. Kiállás nélkül legfeljebb <b>{save}</b> (most {now}).":
      "Short by <b>{n} laps</b> of {res}. Without stopping, use at most <b>{save}</b> (now {now}).",
    "Kiállás kell": "Pit stop needed",
    "{res} a(z) <b>{n}. kör</b> végéig elég.": "{res} lasts until the end of <b>lap {n}</b>.",
    "A VE": "VE", "Az üzemanyag": "Fuel",
    "Még nincs teljes kör.": "No complete lap yet.",
    // ---------------------------------------------------------------- Gumi & palya ful
    "GUMIK": "TYRES", "felület bal·közép·jobb (°C) · nyomás kPa": "surface left·centre·right (°C) · pressure kPa",
    "HIDEG GUMI": "COLD TYRES", "IDŐJÁRÁS & PÁLYA": "WEATHER & TRACK",
    "NEDVESSÉG (MIN · ÁTLAG · MAX)": "WETNESS (MIN · AVG · MAX)", "AUTÓ": "CAR",
    "GUMI ELŐREJELZÉS (MARADT %)": "TYRE FORECAST (% LEFT)",
    "BAL ELSŐ": "FRONT LEFT", "JOBB ELSŐ": "FRONT RIGHT", "BAL HÁTSÓ": "REAR LEFT", "JOBB HÁTSÓ": "REAR RIGHT",
    "KARKASZ": "CARCASS", "NYOMÁS": "PRESSURE", "MARADT": "LEFT", "FÉK": "BRAKE",
    "BE": "FL", "JE": "FR", "BH": "RL", "JH": "RR", "most": "now",
    "kiállásig ({n} kör)": "to the stop ({n} laps)", "célig ({n} kör)": "to the finish ({n} laps)",
    "teljes stint ({n} kör)": "full stint ({n} laps)", "egy tiszta kör után számol": "calculated after one clean lap",
    "−{x}%/kör": "−{x}%/lap",
    "LEVEGŐ": "AIR", "PÁLYA": "TRACK", "ESŐ": "RAIN", "FELHŐZET": "CLOUD", "VÍZ": "WATER", "OLAJ": "OIL",
    "TÚLMELEGEDÉS": "OVERHEATING", "IGEN": "YES", "NINCS": "NO", "nincs": "none",
    "sérülés {i}. zóna: {d}": "damage zone {i}: {d}", "súlyos": "severe", "enyhe": "minor", "nincs sérülés": "no damage",
    // ---------------------------------------------------------------- G-ero ful
    "OLDAL": "LATERAL", "HOSSZ": "LONGITUDINAL", "BAL KANYAR": "LEFT TURN", "JOBB KANYAR": "RIGHT TURN",
    "FÉKEZÉS": "BRAKING", "GYORSÍTÁS": "ACCELERATING", "csúcsértékek · koppints a nullázáshoz": "peak values · tap to reset",
    "GÁZ": "THROTTLE", "PONT IRÁNYA": "DOT DIRECTION", "Érzett erő (F1)": "Felt force (F1)", "Gyorsulás": "Acceleration",
    "SKÁLA": "SCALE", "NYOMVONAL": "TRAIL", "Rövid": "Short", "Hosszú": "Long", "Ki": "Off",
    // ---------------------------------------------------------------- Gombok, Naplo
    "Demó mód: a gombok csak felvillannak, nem nyomnak semmit.": "Demo mode: the buttons only flash, they don't press anything.",
    "A vJoy nem elérhető a PC-n": "vJoy is not available on the PC",
    " – nézd meg az LMU Tablet ablakát a PC-n (vJoy újra).": " – check the LMU Tablet window on the PC (Retry vJoy).",
    "Nem sikerült": "Failed",
    "KÖRNAPLÓ": "LAP LOG", "Kör": "Lap", "Köridő": "Lap time", "Üza. L": "Fuel L", "Pálya": "Track",
    "BOX": "PIT", "ÉRV.": "INV.", "Még nincs befejezett kör ebben a sessionben.": "No completed lap in this session yet.",
    "mentve: naplo\\": "saved: naplo\\", "a körök a naplo\\ mappába mentődnek": "laps are saved to the naplo\\ folder",
    "hibás kérés": "bad request",
    // ---------------------------------------------------------------- allapotkartya
    "session vége": "session over", "Session vége": "Session over", "Helyezés": "Position", "Osztályban": "In class",
    "Befejezett körök": "Completed laps",
    "A felvétel elmentve – bármikor visszanézheted.": "The recording is saved – you can replay it any time.",
    "Szünet – a játék menüben vagy garázsban van": "Paused – the game is in the menu or garage",
    "Utolsó állás": "Last state", "Amint visszamész a pályára, a kijelző magától folytatja.": "As soon as you go back on track, the display continues automatically.",
    "A pilóta még nincs pályán": "The driver is not on track yet", "Várakozás az LMU-ra…": "Waiting for LMU…",
    "Az LMU fut – várakozás a sessionre…": "LMU is running – waiting for a session…",
    "Indítsd el a Le Mans Ultimate-et, és menj ki a pályára – a kijelző magától éled.": "Start Le Mans Ultimate and go on track – the display comes alive automatically.",
    "Menj ki a pályára (edzés, időmérő vagy futam) – a kijelző magától éled.": "Go on track (practice, qualifying or race) – the display comes alive automatically.",
    "Legutóbbi felvétel": "Latest recording", "Felvételek": "Recordings", "Demó kipróbálása": "Try the demo",
    "A kijelző magától éled, amint a pilóta kimegy a pályára.": "The display comes alive as soon as the driver goes on track.",
    "Utolsó állás megtekintése": "Show the last state", "Legjobb kör": "Best lap",
    // ---------------------------------------------------------------- egyensuly & beallitas
    "Kanyarok – idő": "Corners – time", "Egyensúly & beállítás": "Balance & setup", "Bemenet": "Entry", "Közép": "Mid",
    "Kijárat": "Exit", "fékezve": "braking", "gázon": "on throttle", "Jelleg": "Character",
    "{hol} {mi}": "{mi} {hol}", "AK = alulkormányzott": "US = understeer", "TK = túlkormányzott": "OS = oversteer",
    "Bem.": "Entry", "Köz.": "Mid", "Kij.": "Exit", "AK": "US", "TK": "OS",
    "kanyarbemenetnél": "on entry", "a kanyar közepén": "mid-corner", "kijáratnál": "on exit",
    "alulkormányzott": "understeer", "túlkormányzott": "oversteer", "erősen": "strong",
    "kiegyensúlyozott": "balanced", "nincs elég adat": "not enough data", "Autó egyensúly": "Car balance",
    "{n} kör alapján": "from {n} laps", "leginkább": "mostly",
    "Az egyensúly-méréshez legalább egy teljes kör kell (kanyarokban, 0,5 G felett). A demó és az élő adat is méri; régebbi felvételekben nincs ilyen adat.":
      "Balance needs at least one complete lap (in corners, above 0.5 G). Live data and the demo measure it; older recordings don't have it.",
    "Autóban": "In car", "Garázsban": "In garage", "Vezetés": "Driving",
    "fékerő-elosztás hátrébb: BB {a}% → {b}%": "brake bias rearward: BB {a}% → {b}%",
    "fékerő-elosztás előrébb: BB {a}% → {b}%": "brake bias forward: BB {a}% → {b}%",
    "ha nem elég: első stabilizátor puhábbra ({a} → {b})": "if not enough: softer front anti-roll bar ({a} → {b})",
    "puhább első rugó / stabilizátor, vagy kevesebb diff-zár lassításra (coast)": "softer front spring / ARB, or less diff lock off-throttle (coast)",
    "engedd fel fokozatosan a féket egészen a csúcsig (trail braking), ne fordulj be teljes fékkel": "release the brake gradually all the way to the apex (trail braking), don't turn in on full brake",
    "több diff-zár lassításra (coast / preload), vagy puhább hátsó stabilizátor": "more diff lock off-throttle (coast / preload), or softer rear ARB",
    "a kemény fékezés maradjon egyenesben, a kormányt csak a fék oldásával told": "keep the hard braking straight, add steering only as you release the brake",
    "első stabilizátor puhábbra ({a} → {b})": "softer front ARB ({a} → {b})",
    "vagy hátsó stabilizátor keményebbre ({a} → {b})": "or stiffer rear ARB ({a} → {b})",
    "több első szárny, vagy alacsonyabb első / magasabb hátsó hasmagasság": "more front wing, or lower front / higher rear ride height",
    "ne told túl a kormányt: kicsit lassabb csúcs, korábbi gáz": "don't over-drive the steering: slightly slower apex, earlier throttle",
    "hátsó stabilizátor puhábbra ({a} → {b})": "softer rear ARB ({a} → {b})",
    "vagy első stabilizátor keményebbre ({a} → {b})": "or stiffer front ARB ({a} → {b})",
    "több hátsó szárny, vagy alacsonyabb hátsó hasmagasság": "more rear wing, or lower rear ride height",
    "simább kormánymozdulatok, a gázt ne vedd el hirtelen a kanyarban": "smoother steering, don't lift abruptly mid-corner",
    "kevesebb diff-zár gázra (power), több első szárny": "less diff lock on throttle (power), more front wing",
    "a teljes gázzal várj, amíg kiegyenesedik a kormány": "wait with full throttle until the steering unwinds",
    "kipörgésgátló egy fokkal erősebbre: TC {a} → {b}": "traction control one step higher: TC {a} → {b}",
    "vagy hátsó stabilizátor puhábbra ({a} → {b})": "or softer rear ARB ({a} → {b})",
    "puhább hátsó rugó, több hátsó szárny, kevesebb diff-zár gázra": "softer rear spring, more rear wing, less diff lock on throttle",
    "fokozatosabb gázadás, több kormány-visszavétel a kijáraton": "smoother throttle, unwind more steering on exit",
    "Az autó kiegyensúlyozott – nincs egyértelmű alul- vagy túlkormányzottság.": "The car is balanced – no clear understeer or oversteer.",
    "BEÁLLÍTÁSI JAVASLATOK": "SETUP SUGGESTIONS",
    "Egyszerre egy dolgot változtass, és menj legalább 2–3 kört. A stabilizátornál általában a nagyobb szám a keményebb.":
      "Change one thing at a time and drive at least 2–3 laps. For anti-roll bars a higher number is usually stiffer.",
    "kiinduló": "baseline", "BEÁLLÍTÁS-VÁLTOZATOK EBBEN A SESSIONBEN": "SETUP VARIANTS IN THIS SESSION",
    "Beállítás": "Setup", "Körök": "Laps", "Medián": "Median", "Egyensúly": "Balance",
    "Ha az autóban átállítasz valamit (BB, TC, stabilizátor…), itt külön sorban látod, mit hozott.":
      "If you change something in the car (BB, TC, anti-roll bar…), you'll see what it did in a separate row here.",
    "Egyensúly: az első és a hátsó kerekek átlagos csúszási szögének különbsége (fok), csak kanyarban (0,5 G felett). AK = alulkormányzott (az eleje csúszik jobban), TK = túlkormányzott (a hátulja). A kanyarok értéke a session összes köréből átlagolt. A javaslatok irányok: egyszerre egy dolgot változtass, és nézd meg a változatok táblájában, mit hozott.":
      "Balance: difference of the average front and rear tyre slip angles (degrees), only in corners (above 0.5 G). US = understeer (the front slides more), OS = oversteer (the rear). Corner values are averaged over all laps of the session. Suggestions are directions: change one thing at a time and check the variants table to see what it did.",
    "Húzással kijelölhetsz, görgővel nagyíthatsz (Shift+görgő: mozgatás), dupla kattintás: teljes kör · érintéssel: két ujjal csippents":
      "Drag to select, scroll to zoom (Shift+scroll: pan), double-click: full lap · touch: pinch with two fingers",
    // ---------------------------------------------------------------- elo edzo
    "EDZŐ": "COACH", "Cél": "Target", "Következő": "Next", "Új legjobb kör!": "New best lap!",
    "fékpont {b} m · csúcs {v} km/h": "brake {b} m · apex {v} km/h",
    "Legutóbb jó volt – ugyanígy: {t}": "Good last time – same again: {t}",
    "Fékezz később: {b} m-rel a csúcs előtt (legutóbb {l} m)": "Brake later: {b} m before the apex (last {l} m)",
    "Fékezz {n} m-rel korábban – túlfékezted, lassú lett a csúcs": "Brake {n} m earlier – you overbraked, apex was slow",
    "Vigyél több sebességet a csúcsra: {v} km/h (legutóbb {l})": "Carry more apex speed: {v} km/h (last {l})",
    "Adj hamarabb teljes gázt: {f} m-rel a csúcs után (legutóbb {l} m)": "Full throttle sooner: {f} m after the apex (last {l} m)",
    "Adj hamarabb teljes gázt: már {f} m-rel a csúcs előtt (legutóbb {l} m)": "Full throttle sooner: {f} m before the apex (last {l} m)",
    "A kijáraton veszítettél – nyitottabb ív, korábbi gáz": "Lost time on exit – open the line, throttle earlier",
    "gyorsabb, mint a legjobb!": "faster than your best!", "mint a legjobb": "same as best",
    "{n} m-rel korábban fékeztél": "braked {n} m earlier", "{v} km/h-val lassabb csúcs": "apex {v} km/h slower",
    "{n} m-rel később teljes gáz": "full throttle {n} m later", "lassabb kijárat": "slower exit",
    "legtöbbet itt veszítetted:": "biggest losses:",
    "Edző kikapcsolva – koppints a bekapcsoláshoz": "Coach off – tap to turn on",
    "Az edző egy érvényes, teljes kör után indul.": "The coach starts after one complete valid lap.",
    // ---------------------------------------------------------------- Gorbek ful
    "Görbék": "Telemetry", "VEZETÉSI SZOKÁSOK": "DRIVING HABITS",
    "A két kör más pályáról / pályahosszról van – nem vethető össze.": "The two laps are from different tracks / track lengths – can't compare.",
    "Ez a felvétel": "This recording", "Ez a session": "This session", "érv.": "inv.", "box": "pit",
    "Legutóbbi kör (automatikus)": "Latest lap (automatic)", "Legjobb kör (automatikus)": "Best lap (automatic)",
    "— nincs —": "— none —",
    "Gurulás {m} m ({s} mp) – se gáz, se fék": "Coasting {m} m ({s} s) – no throttle, no brake",
    "ABS {m} m – túl erős fékezés?": "ABS {m} m – braking too hard?",
    "TC {m} m – korai vagy hirtelen gáz": "TC {m} m – throttle too early or too abrupt",
    "Gázelvétel a kijáraton: {a}% → {b}%": "Lift on exit: {a}% → {b}%",
    "Fokozatos fékelengedés (trail braking) {m} m": "Progressive brake release (trail braking) {m} m",
    "Hirtelen fékelengedés ({m} m)": "Abrupt brake release ({m} m)",
    "Csúcssebesség {a} km/h (B: {b})": "Apex speed {a} km/h (B: {b})",
    "Legkisebb fokozat: {a} (B: {b})": "Lowest gear: {a} (B: {b})",
    "Átlagos G a kanyarban {a} (B: {b}) – {w}": "Average G in the corner {a} (B: {b}) – {w}",
    "jobban kihasználod a tapadást": "you use more of the grip", "maradt még tapadás": "there is grip left",
    "Még nincs rögzített kör. A kör végén magától megjelenik.": "No recorded lap yet. It appears automatically at the end of the lap.",
    "VEZETÉSI SZOKÁSOK · {k}": "DRIVING HABITS · {k}", "VEZETÉSI SZOKÁSOK · TELJES KÖR": "DRIVING HABITS · FULL LAP",
    "Kanyaridő": "Corner time", "Fékpont (m a csúcs előtt)": "Braking point (m before apex)", "Csúcssebesség": "Apex speed",
    "Teljes gáz (m a csúcs után)": "Full throttle (m after apex)", "Gurulás": "Coasting", "Átlagos G": "Average G",
    "Nincs feltűnő hiba ebben a kanyarban.": "Nothing notable in this corner.", "Összesen": "Total", "gurulás": "coasting",
    "Teljes kör": "Full lap", "Időkülönbség A−B": "Time delta A−B", "Gáz": "Throttle", "Fék": "Brake", "Fokozat": "Gear",
    "Kormány": "Steering", "(ehhez a körhöz nincs ív-adat)": "(no racing-line data for this lap)",
    "Koppints / húzd az ujjad a görbéken: itt látod az értékeket.": "Tap / drag on the charts to see the values here.",
    // ---------------------------------------------------------------- Felvetelek, visszajatszas
    "LMU visszajátszás": "LMU replay", "▶ VISSZAJÁTSZÁS": "▶ REPLAY",
    "FELVÉTELEK – KORÁBBI SESSIONÖK": "RECORDINGS – PAST SESSIONS", "↻ Frissítés": "↻ Refresh",
    "Mikor": "When", "Pálya · autó · session": "Track · car · session", "Hossz": "Length", "Legjobb": "Best", "Méret": "Size",
    "A program minden sessiont magától felvesz (csak a játékban töltött időt). Visszajátszásban minden fül működik: térkép, 3D, elemzés, stratégia, gumik. Fájlok: tablet\\felvetelek\\":
      "Every session is recorded automatically (only the time spent on track). In replay every tab works: map, 3D, analysis, strategy, tyres. Files: tablet\\felvetelek\\",
    "● Élő": "● Live", "Vissza az élő adathoz": "Back to live data",
    "Még nincs felvétel. A következő sessionöd magától felvételre kerül.": "No recordings yet. Your next session will be recorded automatically.",
    "felvétel folyik": "recording", "felvétel betöltése…": "loading recording…", "Visszajátszás": "Replay", "nincs ilyen felvétel": "recording not found",
    // ---------------------------------------------------------------- PC-s ablak
    "Nyisd meg a tablet Chrome böngészőjében": "Open this in the tablet's Chrome browser",
    "Másolás": "Copy",
    "Képernyő ébren tartása akkuról: a tableten": "To keep the screen awake on battery, open on the tablet",
    "→ „Insecure origins treated as secure” → írd be:": "→ “Insecure origins treated as secure” → enter:",
    "→ Enabled → Relaunch. Ezután a ⛶ gomb zölden világít.": "→ Enabled → Relaunch. The ⛶ button then turns green.",
    "Megosztás a haveroknak (Discord) · csak nézés, gombok nélkül": "Share with friends (Discord) · view only, no buttons",
    "ki": "off", "indul…": "starting…", "él · {n} néző": "live · {n} viewers", "hiba": "error",
    "Ingyenes Cloudflare link: a nézőknek csak meg kell nyitniuk böngészőben. Minden indításnál új link.":
      "Free Cloudflare link: viewers just open it in a browser. A new link every time you start.",
    "Új link": "New link", "Megosztás indítása": "Start sharing", "Megosztás leállítása": "Stop sharing",
    "Session": "Session", "Pálya · autó": "Track · car", "Rögzített kör": "Laps recorded",
    "A körök a naplo\\ mappába mentődnek.": "Laps are saved to the naplo\\ folder.",
    "Mentve: naplo\\{f}": "Saved: naplo\\{f}", "Napló mappa": "Log folder",
    "Gombok · vJoy-sorszám": "Buttons · vJoy number", "vJoy újra": "Retry vJoy", "Szerkesztés": "Edit", "Újratöltés": "Reload",
    "Az LMU-ban a Controls menüben kösd a funkciót: kattints a hozzárendelésre, majd nyomd meg itt a „Teszt”-et vagy a tableten a gombot.":
      "In LMU, bind the function in the Controls menu: click the binding, then press “Test” here or the button on the tablet.",
    "Teszt": "Test", "Tablet: {n} csatlakozva": "Tablet: {n} connected", "Tablet: nincs": "Tablet: none",
    "Hiányzik a tablet\\cloudflared.exe.": "tablet\\cloudflared.exe is missing.",
    // szerver oldali allapotszovegek
    "nincs játék": "no game", "élő adat": "live data", "szünet / menü": "paused / menu", "session vége": "session over",
    "Nem található a cloudflared.exe a tablet\\ mappában.": "cloudflared.exe was not found in the tablet\\ folder.",
    "Az alagút leállt.": "The tunnel stopped.",
    "Megosztás: alagút indul…": "Sharing: tunnel starting…", "Megosztás: az alagút él.": "Sharing: the tunnel is up.",
    "Megosztás leállítva.": "Sharing stopped.",
    "Megosztás: új link – a régi link már nem működik.": "Sharing: new link – the old link no longer works.",
    "A vJoy telepitve van, de nincs engedelyezve (Configure vJoy).": "vJoy is installed but not enabled (Configure vJoy).",
  };

  // szervertol erkezo, valtozot tartalmazo szovegek
  const PATTERNS = [
    [/^LMU: (.*)$/, (m, a) => "LMU: " + tx(a)],
    [/^Megosztás: (.*)$/, (m, a) => "Sharing: " + tx(a)],
    [/^(\d+)\. eszköz, (\d+) gomb$/, "device $1, $2 buttons"],
    [/^gombok\.ini: hibás szakasz \[(.*)\] \((.*)\) – kihagyva$/, "gombok.ini: invalid section [$1] ($2) – skipped"],
    [/^FIGYELEM: a gombok\.ini (\d+)\. gombot is használ, a vJoy-on csak (\d+) van\.$/, "WARNING: gombok.ini uses button $1, but vJoy only has $2."],
    [/^gombok\.ini újratöltve: (\d+) gomb\.$/, "gombok.ini reloaded: $1 buttons."],
    [/^A (\d+) port foglalt – fut már egy másik példány \(vagy a régi MIDI\+tablet verzió\)\? \((.*)\)$/s,
      "Port $1 is in use – is another instance (or the old MIDI+tablet version) already running? ($2)"],
    [/^A nézői szerver nem indult \(a (\d+) port foglalt\?\): (.*)$/s, "The viewer server did not start (port $1 in use?): $2"],
    [/^A cloudflared nem indult: (.*)$/s, "cloudflared did not start: $1"],
    [/^terkep: (.*)$/s, "map: $1"],
    [/^vJoy: (.*)$/s, (m, a) => "vJoy: " + tx(a)],
    [/^Nem talalhato a vJoy: ([^\n]*)(\n.*)?$/s, "vJoy not found: $1\nInstall vJoy, or fix the path in gombok.ini."],
    [/^A vJoy (\d+)\. eszkoz allapota: (.*)$/s, "vJoy device $1 status: $2"],
    [/^A vJoy (\d+)\. eszkozt nem sikerult lefoglalni\.(.*)$/s, "Could not acquire vJoy device $1.$2"],
  ];

  let lang = null;
  try { lang = localStorage.getItem("lang"); } catch (e) { /* nincs tarolo */ }
  if (lang !== "hu" && lang !== "en") lang = /^hu\b/i.test(navigator.language || "hu") ? "hu" : "en";
  document.documentElement.lang = lang;

  const norm = (s) => s.replace(/\s+/g, " ").trim();
  const fill = (s, v) => (v ? s.replace(/\{(\w+)\}/g, (m, k) => (v[k] !== undefined && v[k] !== null ? v[k] : m)) : s);

  function t(s, v) {
    if (lang === "en") {
      const e = EN[s];
      if (e !== undefined) s = e;
    }
    return fill(s, v);
  }
  function tx(s) {
    if (lang !== "en" || !s || typeof s !== "string") return s;
    if (EN[s] !== undefined) return EN[s];
    for (const [re, rep] of PATTERNS) if (re.test(s)) return s.replace(re, rep);
    return s;
  }
  const ATTRS = ["title", "placeholder", "aria-label"];
  function apply(root) {
    if (lang !== "en") return;
    const w = document.createTreeWalker(root || document.body, NodeFilter.SHOW_TEXT, {
      acceptNode: (n) => (n.parentNode && /^(SCRIPT|STYLE)$/.test(n.parentNode.nodeName) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
    });
    const nodes = [];
    while (w.nextNode()) nodes.push(w.currentNode);
    for (const n of nodes) {
      const k = norm(n.nodeValue);
      if (k && EN[k] !== undefined) {
        const lead = n.nodeValue.match(/^\s*/)[0], trail = n.nodeValue.match(/\s*$/)[0];
        n.nodeValue = lead + EN[k] + trail;
      }
    }
    for (const a of ATTRS) {
      for (const e of (root || document).querySelectorAll(`[${a}]`)) {
        const k = norm(e.getAttribute(a));
        if (EN[k] !== undefined) e.setAttribute(a, EN[k]);
      }
    }
    if (EN[norm(document.title)] !== undefined) document.title = EN[norm(document.title)];
  }
  function setLang(l) {
    try { localStorage.setItem("lang", l); } catch (e) { /* - */ }
    location.reload();
  }
  return { get lang() { return lang; }, t, tx, apply, setLang, EN };
})();
const T = I18N.t, TX = I18N.tx;
