"""Palyaterkep tanulasa (v4: + magassag, palyaszelesseg, sebessegprofil).

Az LMU shared memory nem tartalmazza a palya rajzat (a jatek palyacsomagjai
titkositottak), csak az autok vilagkoordinatajat (mPos). Ket forrasbol rajzolunk:

1. SAJAT TISZTA KOR (pontos): a sajat auto poziciojat ~90 Hz-cel latjuk, es azt
   is, hogy a kerekek fuben/kavicson vannak-e. Egy teljes, tiszta kor (nem
   ervenytelen, nincs kerek fuben/foldon/kavicson, nincs box) sur, pontos
   vonalat ad. Legfeljebb 3 tiszta kor atlaga.
2. MEZONY (atmeneti): a tobbi auto 4 Hz-es poziciojabol, 4 m-es szakaszonkent a
   mintak MEDIANJA; a mar kialakult vonaltol 10 m-nel messzebbi mintat (kicsuszas)
   eldobjuk, es a szakasz tipikus sebessegenel joval lassabb autot is.

A vegen kiugro-szures (Hampel) es Gauss-simitas. A kesz terkep palyankent
mentodik (palyak\\*.json, "ver": 2); a regi (v1) mentest figyelmen kivul hagyja.
"""
import json
import math

import elemzes
import os
import statistics
from collections import deque

HERE = os.path.dirname(os.path.abspath(__file__))
MAP_DIR = os.path.join(HERE, "palyak")
VER = 5                   # v5: + a jatek kozepvonalabol es palyaszeleibol rogzitett palyahatar (gedges)
LOAD_VERS = (3, 4, 5)
SURF_CELL = 0.5           # talaj-racs cellameret (m)
SURF_CAT = {2: 1, 3: 2, 4: 3, 5: 4}   # LMU mSurfaceType -> 1 fu, 2 fold, 3 kavics, 4 razoko (0/1 aszfalt)
GAME_SAMPLES = 40         # szakaszonkent ennyi (oldalhelyzet, jatek-kozepvonal, palyaszel) minta
GAME_FIX_COVER = 0.85     # ennyi szakaszon kell eleg minta, hogy a palyaszeleket veglegesitsuk
GAME_FIX_MIN = 4          # ... szakaszonkent legalabb ennyi (a reseket interpolacio + simitas tolti ki)
WIDTH_SAMPLES = 60        # szakaszonkent ennyi oldaliranyu eltetes (palyaszelesseg)
ELEV_SAMPLES = 15
CAR_HALF = 1.1            # az auto fel-szelessege: a kozeppontok burkolojahoz adjuk
BIN = 4.0                 # meter / szakasz
OTHER_SAMPLES = 15        # szakaszonkent ennyi mezony-minta (median)
SLOW_RATIO = 0.65         # a szakasz tipikus (gyors) tempojanak ennyi szazaleka alatt: box utca / megpordult
OUTLIER_M = 10.0          # ennyinel messzebb a kialakult vonaltol = kicsuszas
DONE_COVERAGE = 0.97
OWN_MAX_LAPS = 3
OFF_SURFACES = (2, 3, 4)  # fu, fold, kavics (5 = rumble strip: az rendben van)


def _median_xy(samples):
    return (statistics.median(s[0] for s in samples), statistics.median(s[1] for s in samples))


def smooth_closed(pts, sigma_bins=1.5, hampel_k=5, hampel_m=4.0):
    """Zart gorbe: hezagkitoltes, kiugro-csere (Hampel), Gauss-simitas.
    pts: [ [x,z] | None ]  ->  [ [x,z] ] (vagy a bemenet, ha keves a pont)."""
    n = len(pts)
    idx = [i for i, p in enumerate(pts) if p]
    if len(idx) < max(10, n * 0.5):
        return pts
    xs, zs = [0.0] * n, [0.0] * n
    for k, a in enumerate(idx):                       # hezagok linearis kitoltese (korkorosen)
        b = idx[(k + 1) % len(idx)]
        gap = (b - a) % n or n
        for j in range(gap):
            f = j / gap
            xs[(a + j) % n] = pts[a][0] + (pts[b][0] - pts[a][0]) * f
            zs[(a + j) % n] = pts[a][1] + (pts[b][1] - pts[a][1]) * f
    hx, hz = xs[:], zs[:]                             # Hampel: a szomszedok medianjatol messze levo pont
    for i in range(n):
        nb = [(i + d) % n for d in range(-hampel_k, hampel_k + 1) if d]
        mx = statistics.median(xs[j] for j in nb)
        mz = statistics.median(zs[j] for j in nb)
        if math.hypot(xs[i] - mx, zs[i] - mz) > hampel_m:
            hx[i], hz[i] = mx, mz
    r = max(1, int(sigma_bins * 3))                   # Gauss-simitas
    w = [math.exp(-(d * d) / (2 * sigma_bins * sigma_bins)) for d in range(-r, r + 1)]
    ws = sum(w)
    out = []
    for i in range(n):
        sx = sum(w[d + r] * hx[(i + d) % n] for d in range(-r, r + 1)) / ws
        sz = sum(w[d + r] * hz[(i + d) % n] for d in range(-r, r + 1)) / ws
        out.append([round(sx, 2), round(sz, 2)])
    return out


class TrackMap:
    def __init__(self, persist=True):
        self.key = None
        self.version = 0
        self.persist = persist      # demo modban nem ment es nem tolt
        self._cache = None

    # ---------------------------------------------------------------- allapot
    def _path(self):
        track, length = self.key
        safe = "".join(c if c.isalnum() else "_" for c in track)[:60]
        return os.path.join(MAP_DIR, f"{safe}_{length}.json")

    def ensure(self, track, length, force=False):
        """Uj palya/hossz eseten ujrakezd (vagy betolti a mentett terkepet)."""
        if length <= 0:
            return
        key = (track, int(round(length)))
        if key == self.key and not force:
            return
        self.key = key
        self.length = length
        self.n = n = int(length / BIN) + 1
        self.other = [deque(maxlen=OTHER_SAMPLES) for _ in range(n)]       # (x, z, sebesseg)
        self.speeds = [deque(maxlen=OTHER_SAMPLES) for _ in range(n)]      # minden athalado sebessege
        self.own_sx, self.own_sz, self.own_n = [0.0] * n, [0.0] * n, [0] * n
        self.own_laps = 0
        self.loaded_pts = None          # mezonybol tanult, mentett terkep (amig nincs sajat kor)
        self.s1, self.s2 = [], []
        self.prev_sector = {}
        self.lap_buf, self.lap_dirty, self.lap_no = [], True, None
        self.done = False
        self._dirty = 0
        self._cache = None
        # magassag, palyaszelesseg, sebessegprofil
        self.elev_y = [deque(maxlen=ELEV_SAMPLES) for _ in range(n)]
        self.offs = [deque(maxlen=WIDTH_SAMPLES) for _ in range(n)]
        self.loaded_elev = self.loaded_edges = None
        # a jatek sajat palya-adata: mPathLateral (oldalhelyzet a kozepvonalhoz) + mTrackEdge (a szel azon az oldalon)
        self.gsamp = [deque(maxlen=GAME_SAMPLES) for _ in range(n)]
        self.gedges = None              # rogzitett palyahatar vilagkoordinataban: [[bal x, z], [jobb x, z]] / szakasz
        self.gsign = None
        self.gpart = None               # elozo sessionok felkesz jatek-mintai (vilag-kozeppont, bal, jobb, db) / szakasz
        # talaj-terkep: (ix, iz) -> [aszfalt, fu, fold, kavics, razoko] talalatszam (csak ahol volt nem-aszfalt)
        self.surf = {}
        self.surf_last = {}             # (auto, kerek) -> (x, z, kategoria, ido) a vonalmenti kitolteshez
        self.surf_skip = set()          # boxban / box utcan / lassan halado autok (a box utca feluletet nem gyujtjuk)
        self.surf_ver = 0
        self._surf_cache = None
        self._geo = None
        self._extra_cache = None
        self._extra_new = 0
        self._extra_ticks = 0
        self.proj_b = None
        self.own_s = self.own_off = None
        self.own_last_b = None
        self.spd_cur = [None] * n
        self.spd_last = self.spd_best = None
        self.last_time = self.best_time = None
        self.lap_invalid = False
        self.lap_pit = False
        self.spd_ver = 0
        self.anal = elemzes.LapAnalyzer(n, BIN)
        self.version += 1
        if not self.persist or force:
            return
        try:
            with open(self._path(), encoding="utf-8") as f:
                d = json.load(f)
            if d.get("ver") not in LOAD_VERS or d.get("n") != n:
                return                  # regi (v1/v2) vagy mas hosszu mentes: ujratanul
            self.loaded_elev = d.get("elev")
            self.loaded_edges = d.get("edges")
            self.gedges = d.get("gedges")
            self.gpart = d.get("gpart") if not self.gedges else None
            self.gsign = d.get("gsign")
            sf = d.get("surf")
            if sf and sf.get("cell") == SURF_CELL:
                c = sf.get("c") or []
                for i in range(0, len(c) - 6, 7):
                    self.surf[(c[i], c[i + 1])] = list(c[i + 2:i + 7])
                self.surf_ver += 1
            if d.get("corners"):
                self.anal = elemzes.LapAnalyzer(n, BIN, d["corners"])
            if d.get("source") == "own":
                k = max(1, int(d.get("own_laps", 1)))
                for i, p in enumerate(d["pts"]):
                    if p:
                        self.own_sx[i], self.own_sz[i], self.own_n[i] = p[0] * k, p[1] * k, k
                self.own_laps = k
            else:
                self.loaded_pts = d["pts"]
            self.s1 = [d["s1"]] * 5 if d.get("s1") else []
            self.s2 = [d["s2"]] * 5 if d.get("s2") else []
            self.done = True
        except (OSError, ValueError, KeyError, IndexError, TypeError):
            pass

    def relearn(self):
        """Az aktualis palya terkepet eldobja es ujratanulja (a mentest is felulirja majd)."""
        if self.key:
            self.ensure(self.key[0], self.length, force=True)

    # ---------------------------------------------------------------- mezony (4 Hz)
    def feed(self, vehs):
        if not self.key:
            return
        self._sectors(vehs)
        self.surf_skip = {v["id"] for v in vehs if v["inPits"] or v.get("pitState", 0) >= 2 or v["control"] < 0
                          or v["spd"] < 8}
        learn_geo = not (self.own_laps or self.loaded_pts)     # mar van jobb forras: csak magassag/szelesseg
        geo = self._geometry()
        if geo and self.gpart and self.gsign and not self.gedges:
            self._seed_gpart(geo)
        changed = False
        for v in vehs:
            # boxban / box utcan (a tavoli autoknal az mInPits nem mindig pontos, ezert a pitState is)
            if v["inPits"] or v.get("pitState", 0) >= 2 or v["control"] < 0 or v["finish"] >= 2 or v["spd"] < 8:
                continue
            ld = v["lapDist"]
            if not (0 <= ld <= self.length + BIN):
                continue
            b = int(ld / BIN) % self.n
            dq, sp = self.other[b], self.speeds[b]
            sp.append(v["spd"])
            ref = sorted(sp)[int(len(sp) * 0.8)]          # a szakasz tipikus gyors tempoja
            if v["spd"] < SLOW_RATIO * ref:
                continue                    # box utca (limiter) vagy megpordult auto
            # magassag es oldalirany (palyaszelesseg) minden ervenyes (nem box, nem lassu) mintabol
            self.elev_y[b].append(v.get("y", 0.0))
            if geo:
                pb, off, dist = self._project(v["x"], v["z"], b)
                if dist < 16:
                    self.offs[pb].append(off)
                pl, ed = v.get("pathLat"), v.get("edge")
                if self.gedges is None and pl is not None and ed and dist < 25 and 1.5 < abs(ed) < 40 and abs(pl) < 30:
                    self.gsamp[pb].append((off, pl, abs(ed)))
            self._extra_new += 1
            if not learn_geo:
                continue
            if dq and any(s[2] < SLOW_RATIO * ref for s in dq):
                # a korabban elfogadott lassu (box utcai) mintak kidobasa, hogy ne ragadjon ra
                kept = [s for s in dq if s[2] >= SLOW_RATIO * ref]
                dq.clear(); dq.extend(kept)
            if len(dq) >= 5:
                mx, mz = _median_xy(dq)
                if math.hypot(v["x"] - mx, v["z"] - mz) > OUTLIER_M:
                    continue                # kicsuszas / rossz minta
            dq.append((v["x"], v["z"], v["spd"]))
            changed = True
        self._extra_tick()
        if changed:
            self._cache = None
            self._geo = None
            if not self.done and self.coverage() >= DONE_COVERAGE and self.s1 and self.s2:
                self.done = True
                self.save()
                self.version += 1
            else:
                self._dirty += 1
                if self._dirty >= 8:        # tanulas kozben ~2 mp-enkent frissul a kep
                    self._dirty = 0
                    self.version += 1

    # ---------------------------------------------------------------- talaj (fu, kavics, razoko), ~20 Hz
    def feed_surface(self, contacts, now):
        """A kerekek alatti talaj gyujtese egy 0,5 m-es vilag-racsra. Nem-aszfalt talalatnal a kerek elozo
        helyetol vonalban kitoltunk (igy folytonos lesz a razoko / a kavicsba vezeto nyom)."""
        if not self.key:
            return
        surf, last, C = self.surf, self.surf_last, SURF_CELL
        new = False
        skip = self.surf_skip
        for vid, ws in contacts:
            if vid in skip:
                last.pop((vid, 0), None)
                continue
            for k, (x, z, st) in enumerate(ws):
                if st == 6 or (x == 0.0 and z == 0.0):
                    continue
                cat = SURF_CAT.get(st, 0)
                key = (round(x / C), round(z / C))
                prev = last.get((vid, k))
                last[(vid, k)] = (x, z, cat, now)
                if not cat:
                    c = surf.get(key)
                    if c is not None and c[0] < 250:
                        c[0] += 1
                    continue
                cells = [key]
                if prev and prev[2] == cat and now - prev[3] < 0.3:
                    d = math.hypot(x - prev[0], z - prev[1])
                    if 0.4 < d < 12:
                        steps = int(d / (C * 0.8))
                        cells = [(round((prev[0] + (x - prev[0]) * j / steps) / C),
                                  round((prev[1] + (z - prev[1]) * j / steps) / C)) for j in range(1, steps + 1)]
                for kk in cells:
                    c = surf.get(kk)
                    if c is None:
                        c = surf[kk] = [0, 0, 0, 0, 0]
                        new = True
                    if c[cat] < 250:
                        c[cat] += 1
        if new:
            self.surf_ver += 1
            self._surf_cache = None

    def features(self):
        """A talajcellakbol tiszta, palyaszel menti alakzatok oldalankent (0 bal, 1 jobb), szakaszonkent:
        kerb[o][b] = razoko kulso szelessege a palyaszeltol (m, 0 = nincs);
        rt[o][b] = kifuto tipusa (0 nincs, 1 fu, 2 fold, 3 kavics), re[o][b] = kiterjedese a szeltol (m).
        Rovid lyukakat kitolt, egy-ket szakaszos zajt eldob, a kiterjedest simitja."""
        edges = self.extras()[1]
        geo = self._geometry()
        key = (self.surf_ver, id(edges), self.version)
        if getattr(self, "_feat_key", None) == key:
            return self._feat
        self._feat_key, self._feat = key, None
        if not geo or not edges or not self.surf:
            return None
        pts, nx, nz = geo
        n = self.n
        grid = {}
        for b, p in enumerate(pts):
            grid.setdefault((int(p[0] // 20), int(p[1] // 20)), []).append(b)
        kerb = [[[] for _ in range(n)] for _ in range(2)]
        cells = [[[] for _ in range(n)] for _ in range(2)]     # kifuto: (tavolsag a szeltol, tipus)
        for (ix, iz), c in list(self.surf.items()):
            t = max(range(1, 5), key=lambda i: c[i])
            if c[t] < 2 or c[t] < c[0] * 0.6:
                continue
            x, z = ix * SURF_CELL, iz * SURF_CELL
            gx, gz = int(x // 20), int(z // 20)
            cand = [b for dx in (-1, 0, 1) for dz in (-1, 0, 1) for b in grid.get((gx + dx, gz + dz), ())]
            if not cand:
                continue
            b = min(cand, key=lambda i: (x - pts[i][0]) ** 2 + (z - pts[i][1]) ** 2)
            off = (x - pts[b][0]) * nx[b] + (z - pts[b][1]) * nz[b]
            L, R = edges[b]
            side = 0 if off > (L + R) / 2 else 1
            d = off - L if side == 0 else R - off          # + = a palyaszelen kivul
            if t == 4:
                if -3.0 < d < 4.0:
                    kerb[side][b].append(d)
            elif -0.5 < d < 60:
                cells[side][b].append((d, t))
        # kifuto: csak a palyaszelhez kapcsolodo resz (a szeltol 3 m-en belul kezdodik, 3 m-nel nagyobb
        # hezag nelkul) - igy egy tavolabbi utca / box utca nyoma nem lesz "kavicsagy"
        run = [[[0, 0, 0, 0] for _ in range(n)] for _ in range(2)]
        ext = [[[] for _ in range(n)] for _ in range(2)]
        for o in range(2):
            for b in range(n):
                cs = sorted(cells[o][b])
                if not cs or cs[0][0] > 3.0:
                    continue
                prev = cs[0][0]
                for d, t in cs:
                    if d - prev > 3.0:
                        break
                    run[o][b][t] += 1
                    ext[o][b].append(d)
                    prev = d

        def runs_fix(mask, gap, minlen):
            """Korkoros maszk: gap-nyi lyukak kitoltese, minlen-nel rovidebb szakaszok eldobasa."""
            m = list(mask)
            if not any(m):
                return m
            start = next(i for i in range(n) if not m[i]) if not all(m) else 0
            i = 0
            while i < n:                                  # lyukak
                b = (start + i) % n
                if not m[b]:
                    j = i
                    while j < n and not m[(start + j) % n]:
                        j += 1
                    if j - i <= gap and i > 0 and j < n:
                        for k in range(i, j):
                            m[(start + k) % n] = True
                    i = j
                else:
                    i += 1
            i = 0
            while i < n:                                  # rovid darabok
                b = (start + i) % n
                if m[b]:
                    j = i
                    while j < n and m[(start + j) % n]:
                        j += 1
                    if j - i < minlen:
                        for k in range(i, j):
                            m[(start + k) % n] = False
                    i = j
                else:
                    i += 1
            return m

        out = {"kerb": [], "rt": [], "re": []}
        for o in range(2):
            km = runs_fix([bool(v) for v in kerb[o]], 3, 2)
            kw = [round(min(2.5, max(1.0, sorted(v)[int(len(v) * 0.9)])), 1) if v else 0 for v in kerb[o]]
            kw = [kw[b] if kw[b] else (1.2 if km[b] else 0) for b in range(n)]
            out["kerb"].append([kw[b] if km[b] else 0 for b in range(n)])
            rm = runs_fix([sum(run[o][b]) > 0 for b in range(n)], 4, 3)
            typ, ex = [0] * n, [None] * n
            for b in range(n):
                if run[o][b] != [0, 0, 0, 0]:
                    typ[b] = max(range(1, 4), key=lambda t: run[o][b][t])
                    ex[b] = max(ext[o][b])
            # lyukak tipusa / kiterjedese a szomszedokbol; kiterjedes simitva
            exf = self._fill([e if rm[b] else None for b, e in enumerate(ex)]) if any(rm) else [0] * n
            exs = self._smooth1(exf, 2.0) if any(rm) else exf
            last = 0
            for b in list(range(n)) * 2:
                if typ[b]:
                    last = typ[b]
                elif rm[b] and last:
                    typ[b] = last
            out["rt"].append([typ[b] if rm[b] else 0 for b in range(n)])
            out["re"].append([round(max(1.5, exs[b] + 1.0), 1) if rm[b] else 0 for b in range(n)])
        self._feat = out
        return out

    def surf_message(self):
        """A kirajzolando talajcellak: [ix, iz, tipus, ...]; tipus 1 fu, 2 fold, 3 kavics, 4 / 5 razoko piros / feher
        (a csikozas a kor menti tavolsagbol, ~1,2 m-enkent)."""
        if self._surf_cache is None:
            geo = self._geometry()
            grid = {}
            if geo:                                     # gyors legkozelebbi-pont kereses a csikozashoz
                for b, p in enumerate(geo[0]):
                    grid.setdefault((int(p[0] // 20), int(p[1] // 20)), []).append(b)
            out = []
            for (ix, iz), c in list(self.surf.items()):
                t = max(range(1, 5), key=lambda i: c[i])
                if c[t] < 2 or c[t] < c[0] * 0.6:
                    continue
                if t == 4:
                    x, z = ix * SURF_CELL, iz * SURF_CELL
                    stripe = (ix + iz) & 1
                    if geo:
                        pts, nx, nz = geo
                        gx, gz = int(x // 20), int(z // 20)
                        cand = [b for dx in (-1, 0, 1) for dz in (-1, 0, 1) for b in grid.get((gx + dx, gz + dz), ())]
                        if cand:
                            b = min(cand, key=lambda i: (x - pts[i][0]) ** 2 + (z - pts[i][1]) ** 2)
                            along = (x - pts[b][0]) * nz[b] - (z - pts[b][1]) * nx[b]
                            stripe = int((b * BIN + along) / 1.2) & 1
                    t = 4 + stripe
                out += (ix, iz, t)
            self._surf_cache = out
        return {"t": "surf", "cell": SURF_CELL, "c": self._surf_cache, "feat": self.features()}

    def _sectors(self, vehs):
        had = (len(self.s1) >= 3, len(self.s2) >= 3)
        self._sectors_feed(vehs)
        if (len(self.s1) >= 3, len(self.s2) >= 3) != had:
            self.version += 1               # a szektorhatar most lett ismert
            if self.done:
                self.save()

    def _sectors_feed(self, vehs):
        for v in vehs:
            prev = self.prev_sector.get(v["id"])
            cur = v["sector"]
            self.prev_sector[v["id"]] = cur
            if prev is None or v["inPits"] or v["spd"] < 5:
                continue
            if prev == 1 and cur == 2:          # 1 = S1, 2 = S2, 0 = S3
                self.s1 = (self.s1 + [v["lapDist"]])[-30:]
            elif prev == 2 and cur == 0:
                self.s2 = (self.s2 + [v["lapDist"]])[-30:]

    # ---------------------------------------------------------------- sajat auto (~90 Hz)
    def feed_player(self, t, in_pits):
        """A sajat auto pozicioja; korvaltaskor egy tiszta kort beepit."""
        if not self.key:
            return
        lap = t["lap"]
        if lap != self.lap_no:
            if self.lap_no is not None and lap == self.lap_no + 1:
                lt = t["et"] - getattr(self, "lap_t0", t["et"])
                self._finish_speed_lap(lt, first=self.lap_first)
                if self.lap_first:
                    self.anal.start_lap()
                else:
                    self.anal.finish_lap(lt, valid=not self.lap_invalid and not self.lap_pit, lapno=self.lap_no,
                                         pit=self.lap_pit)
                    if self.anal.new_corners:
                        self.anal.new_corners = False
                        if self.done:
                            self.save()
            else:
                self.anal.start_lap()
            self.spd_cur = [None] * self.n
            self.lap_invalid = False
            self.lap_pit = bool(in_pits)
            self.lap_first = self.lap_no is None
            self.spd_ver += 1
            if self.lap_no is not None and lap == self.lap_no + 1 and not self.lap_dirty:
                self._add_own_lap(self.lap_buf)
            first = self.lap_no is None    # menet kozben kapcsolodtunk: ezt a kort nem lattuk az elejetol
            self.lap_no = lap
            self.lap_buf = []
            self.lap_t0 = t["et"]
            self.lap_dirty = first or bool(in_pits)
            return
        off = sum(1 for w in t["wheels"] if w.get("surface") in OFF_SURFACES)
        # az ervenytelenseg-jelzo a kor elejen meg a elozo korrol maradhat: 2 mp turelem
        invalid = t["lapInvalid"] and t["et"] - getattr(self, "lap_t0", t["et"]) > 2.0
        if invalid:
            self.lap_invalid = True
        if in_pits:
            self.lap_pit = True
        self._player_extras(t, off, in_pits)
        if off >= 2 or invalid or in_pits or t["spd"] < 20:
            self.lap_dirty = True
        if self.lap_dirty:
            return
        x, _, z = t["pos"]
        buf = self.lap_buf
        if buf and math.hypot(x - buf[-1][0], z - buf[-1][1]) > 60:
            self.lap_dirty = True           # ugras (szunet, visszaallitas)
            return
        if not buf or math.hypot(x - buf[-1][0], z - buf[-1][1]) >= 0.5:
            buf.append((x, z))

    def _add_own_lap(self, buf):
        if len(buf) < self.n * 0.5:
            return
        # kor menti tav a sajat palyan, a jatek kor-hosszara skalazva
        s = [0.0]
        for i in range(1, len(buf)):
            s.append(s[-1] + math.hypot(buf[i][0] - buf[i - 1][0], buf[i][1] - buf[i - 1][1]))
        total = s[-1]
        if not (0.9 * self.length < total < 1.12 * self.length):
            return                          # nem teljes / hibas kor
        sx, sz, cnt = [0.0] * self.n, [0.0] * self.n, [0] * self.n
        for (x, z), d in zip(buf, s):
            b = min(self.n - 1, int(d / total * self.length / BIN))
            sx[b] += x; sz[b] += z; cnt[b] += 1
        if sum(1 for c in cnt if c) < self.n * 0.9:
            return
        if self.own_laps >= OWN_MAX_LAPS:  # a legregebbi kor sulyat csokkentjuk
            k = (OWN_MAX_LAPS - 1) / OWN_MAX_LAPS
            self.own_sx = [v * k for v in self.own_sx]
            self.own_sz = [v * k for v in self.own_sz]
            self.own_n = [v * k for v in self.own_n]
        for b in range(self.n):
            if cnt[b]:
                self.own_sx[b] += sx[b] / cnt[b]
                self.own_sz[b] += sz[b] / cnt[b]
                self.own_n[b] += 1
        # az eddigi oldaleltolasokat megtartjuk: a mezonybol tanult kozepvonal csak ~0.5 m-rel ter el,
        # a sav-szelesseghez (7-14 m) kepest ez elhanyagolhato, igy nem kell ujra kivarni a forgalmat
        self.own_laps = min(OWN_MAX_LAPS, self.own_laps + 1)
        self.loaded_pts = None
        self._geo = None
        self._extra_cache = None
        self.done = True
        self._cache = None
        self.save()
        self.version += 1

    # ---------------------------------------------------------------- geometria, vetites
    def _geometry(self):
        """A kozepvonal pontjai + egyseg-normalisok (csak ha mar hasznalhato a terkep)."""
        if self._geo is not None:
            return self._geo or None
        pts = self.points() if (self.own_laps or self.loaded_pts or self.coverage() > 0.9) else None
        if not pts or any(p is None for p in pts):
            self._geo = False
            return None
        n = len(pts)
        nx, nz = [0.0] * n, [0.0] * n
        for i in range(n):
            a, b = pts[(i - 2) % n], pts[(i + 2) % n]
            tx, tz = b[0] - a[0], b[1] - a[1]
            ln = math.hypot(tx, tz) or 1.0
            nx[i], nz[i] = -tz / ln, tx / ln           # bal oldali normalis (a haladasi iranyhoz kepest)
        self._geo = (pts, nx, nz)
        return self._geo

    def _project(self, x, z, hint, span=12):
        """A pont legkozelebbi kozepvonal-szakasza a hint kornyeken: (bin, oldaleltolas m, tavolsag m)."""
        pts, nx, nz = self._geo
        n = len(pts)
        best, bb = 1e18, hint
        for d in range(-span, span + 1):
            i = (hint + d) % n
            dd = (x - pts[i][0]) ** 2 + (z - pts[i][1]) ** 2
            if dd < best:
                best, bb = dd, i
        off = (x - pts[bb][0]) * nx[bb] + (z - pts[bb][1]) * nz[bb]
        return bb, off, math.sqrt(best)

    def _player_extras(self, t, off_wheels, in_pits):
        geo = self._geometry()
        if not geo:
            return
        x, y, z = t["pos"]
        if self.proj_b is None:
            hint = min(range(self.n), key=lambda i: (x - geo[0][i][0]) ** 2 + (z - geo[0][i][1]) ** 2)
        else:
            hint = self.proj_b
        b, off, dist = self._project(x, z, hint, span=8 if self.proj_b is not None else 3)
        if dist > 40:                    # elveszett a nyom (pl. visszaallitas): teljes kereses legkozelebb
            self.proj_b = self.own_s = None
            return
        self.proj_b = b
        if in_pits:
            self.own_s = None
            return
        if self.spd_cur[b] is None or b != getattr(self, "_spd_last_b", None):
            self.spd_cur[b] = round(t["spd"])
            self.spd_ver += 1
        self._spd_last_b = b
        # folytonos kor menti tavolsag (a szakasz pontjatol az erinto iranyaban), hogy a szakaszhatar
        # athaladasi idejet a ket 90 Hz-es minta kozott interpolalni lehessen
        pts, nx, nz = self._geo
        along = (x - pts[b][0]) * nz[b] - (z - pts[b][1]) * nx[b]
        s_cont = b * BIN + max(-BIN, min(BIN, along))
        self.own_s, self.own_off = s_cont % (self.n * BIN), (off if dist < 16 else None)   # a terkep koveto nezetehez
        acc = t.get("acc") or (0.0, 0.0, 0.0)
        ext = {"steer": t.get("steer"), "gear": t.get("gear"), "glat": acc[0] / 9.81, "glon": acc[2] / 9.81,
               "abs": t.get("absOn"), "tc": t.get("tcOn"), "off": off if dist < 16 else None,
               "bal": t.get("bal") if abs(acc[0]) >= 0.5 * 9.81 else None}
        self.anal.sample(s_cont, t["et"] - getattr(self, "lap_t0", t["et"]), t["spd"], t.get("thr", 0.0), t.get("brk", 0.0), ext)
        if b != self.own_last_b and off_wheels < 2 and t["spd"] > 20:   # szakaszonkent egy minta
            self.own_last_b = b
            self.elev_y[b].append(y)
            if dist < 16:
                self.offs[b].append(off)
            self._extra_new += 1

    def _finish_speed_lap(self, lap_time, first):
        done = sum(1 for v in self.spd_cur if v is not None)
        if first or done < self.n * 0.85 or lap_time <= 0:
            return
        prof = self._fill(self.spd_cur)
        self.spd_last, self.last_time = prof, lap_time
        if not self.lap_invalid and (self.best_time is None or lap_time < self.best_time):
            self.spd_best, self.best_time = prof, lap_time

    @staticmethod
    def _fill(arr):
        """Hezagok linearis kitoltese egy korkoros tombben (None -> interpolalt)."""
        n = len(arr)
        idx = [i for i, v in enumerate(arr) if v is not None]
        if not idx:
            return arr
        out = list(arr)
        for k, a in enumerate(idx):
            b = idx[(k + 1) % len(idx)]
            gap = (b - a) % n or n
            for j in range(1, gap):
                out[(a + j) % n] = round(arr[a] + (arr[b] - arr[a]) * j / gap, 1)
        return out

    def _extra_tick(self):
        """Az uj magassag/szelesseg mintak ~10 mp-enkent frissitik a kepet (es percenkent a mentest)."""
        self._extra_ticks += 1
        if self._extra_ticks % 40 == 0 and self._extra_new:
            self._extra_new = 0
            self._extra_cache = None
            self.version += 1
            if self._extra_ticks % 240 == 0 and self.done:
                self.save()

    def _smooth1(self, vals, sigma=3.0):
        n = len(vals)
        r = int(sigma * 3)
        w = [math.exp(-(d * d) / (2 * sigma * sigma)) for d in range(-r, r + 1)]
        ws = sum(w)
        return [sum(w[d + r] * vals[(i + d) % n] for d in range(-r, r + 1)) / ws for i in range(n)]

    def extras(self):
        """(magassag[], szelek[[bal, jobb]]) vagy None-ok."""
        if self._extra_cache is not None:
            return self._extra_cache
        n = self.n
        ys = [statistics.median(d) if d else None for d in self.elev_y]
        if sum(1 for v in ys if v is not None) < n * 0.5 and self.loaded_elev:
            ys = list(self.loaded_elev)
        elev = None
        if sum(1 for v in ys if v is not None) >= n * 0.5:
            elev = [round(v, 2) for v in self._smooth1(self._fill(ys), 2.0)]
        edges, self.edge_src = self._game_edges(), "game"
        if edges is None:
            edges, self.edge_src = self._traffic_edges(), "traffic"
        self._extra_cache = (elev, edges)
        return self._extra_cache

    def _seed_gpart(self, geo):
        """Az elozo sessionok felkesz mintai mintakent vissza (a sajat ivhez kepest, a mostani geometriaval)."""
        pts, nx, nz = geo
        sg = self.gsign
        for b, g in enumerate(self.gpart):
            if not g or b >= self.n:
                continue
            cx, cz, wl, wr, k = g
            c = (cx - pts[b][0]) * nx[b] + (cz - pts[b][1]) * nz[b]
            for _ in range(min(k, 4)):
                self.gsamp[b].append((c + 2.0, sg * 2.0, wl))
                self.gsamp[b].append((c - 2.0, -sg * 2.0, wr))
        self.gpart = None

    def _gpart_now(self):
        """A mostani (meg nem rogzitett) jatek-mintak tomoren, vilagkoordinataban - mentesre."""
        if self.gpart:                  # meg nem toltottuk vissza: valtozatlanul megtartjuk
            return self.gpart
        geo = self._geometry()
        if self.gedges or not geo or not self.gsign:
            return None
        pts, nx, nz = geo
        sg, out = self.gsign, []
        for b, d in enumerate(self.gsamp):
            if len(d) < 2:
                out.append(None)
                continue
            c = statistics.median([o - sg * p for o, p, _ in d])
            lft = [e for _, p, e in d if sg * p > 0.3]
            rgt = [e for _, p, e in d if sg * p < -0.3]
            wl = statistics.median(lft) if lft else (statistics.median(rgt) if rgt else None)
            wr = statistics.median(rgt) if rgt else wl
            if wl is None:
                out.append(None)
                continue
            out.append([round(pts[b][0] + nx[b] * c, 2), round(pts[b][1] + nz[b] * c, 2), round(wl, 2), round(wr, 2),
                        min(len(d) // 2, 4)])
        return out if any(out) else None

    def _game_edges(self):
        """Palyahatar a jatek kozepvonalabol (mPathLateral) es palyaszeleibol (mTrackEdge), a sajat ivhez
        kepesti [bal, jobb] eltolaskent. Ha mar rogzitett (gedges), abbol; kulonben a mintakbol, es ha eleg
        a minta, rogziti es menti - utana a hatar mar nem valtozik."""
        geo = self._geometry()
        if not geo:
            return None
        pts, nx, nz = geo
        n = self.n
        if self.gedges and len(self.gedges) == n:
            out = []
            for b in range(n):
                (lx, lz), (rx, rz) = self.gedges[b]
                out.append([round((lx - pts[b][0]) * nx[b] + (lz - pts[b][1]) * nz[b], 1),
                            round((rx - pts[b][0]) * nx[b] + (rz - pts[b][1]) * nz[b], 1)])
            return out
        full = [d for d in self.gsamp if len(d) >= 5]
        if len(full) < n * 0.3:
            return None
        # elojel: az LMU oldalhelyzete balra vagy jobbra pozitiv? A helyes elojellel a jatek-kozepvonal
        # helye (sajat ivhez kepest) szakaszon belul minden autonal ugyanaz -> kisebb a szorasa
        sp = sm = 0.0
        for d in full:
            a = [o - p for o, p, _ in d]
            c = [o + p for o, p, _ in d]
            sp += statistics.pstdev(a)
            sm += statistics.pstdev(c)
        sg = 1 if sp <= sm else -1
        if min(sp, sm) > 0.6 * max(sp, sm):
            return None                 # nem egyertelmu (pl. mindenki ugyanott megy): meg varunk
        self.gsign = sg
        C, WL, WR, cnt = [None] * n, [None] * n, [None] * n, 0
        for b, d in enumerate(self.gsamp):
            if len(d) < 3:
                continue
            C[b] = statistics.median([o - sg * p for o, p, _ in d])
            lft = [e for _, p, e in d if sg * p > 0.3]
            rgt = [e for _, p, e in d if sg * p < -0.3]
            WL[b] = statistics.median(lft) if lft else None
            WR[b] = statistics.median(rgt) if rgt else None
            if len(d) >= GAME_FIX_MIN:
                cnt += 1
        for b in range(n):              # ha az egyik oldalrol nincs minta: a masik oldal (kozel szimmetrikus)
            if C[b] is not None:
                WL[b] = WL[b] if WL[b] is not None else WR[b]
                WR[b] = WR[b] if WR[b] is not None else WL[b]
        if sum(1 for v in C if v is not None) < n * 0.5:
            return None
        # a kozepvonal kicsit, a felszelesseg erosebben simitva (a valodi palya szelessege lassan valtozik)
        C = self._smooth1(self._fill(C), 3.0)
        WL = self._smooth1(self._fill(WL), 5.0)
        WR = self._smooth1(self._fill(WR), 5.0)
        width = statistics.median([a + b for a, b in zip(WL, WR)])
        if not 6.0 <= width <= 40.0:
            return None                 # valoszinutlen adat: marad a forgalombol tanult sav
        out = [[round(c + l, 1), round(c - r, 1)] for c, l, r in zip(C, WL, WR)]
        if cnt >= n * GAME_FIX_COVER and self.own_laps:
            # rogzites vilagkoordinataban, hogy a sajat iv kesobbi finomodasa ne mozgassa a hatart
            self.gedges = [[[round(pts[b][0] + nx[b] * l, 2), round(pts[b][1] + nz[b] * l, 2)],
                            [round(pts[b][0] + nx[b] * r, 2), round(pts[b][1] + nz[b] * r, 2)]]
                           for b, (l, r) in enumerate(out)]
            self.gsamp = [deque(maxlen=GAME_SAMPLES) for _ in range(n)]
            self.version += 1
            self._extra_cache = None
            self.save()
        return out

    def _traffic_edges(self):
        n = self.n
        L, R = [None] * n, [None] * n
        for b in range(n):
            d = [o for k in range(-2, 3) for o in self.offs[(b + k) % n]]     # +-8 m-es ablak
            if len(d) >= 10:
                srt = sorted(d)
                hi, lo = srt[int(len(srt) * 0.95)], srt[int(len(srt) * 0.05)]
                L[b] = min(14.0, max(2.5, hi + CAR_HALF))
                R[b] = max(-14.0, min(-2.5, lo - CAR_HALF))
                if L[b] - R[b] < 7.0:                   # legalabb 7 m szeles
                    pad = (7.0 - (L[b] - R[b])) / 2
                    L[b] += pad; R[b] -= pad
            elif self.loaded_edges and self.loaded_edges[b]:
                L[b], R[b] = self.loaded_edges[b]
        edges = None
        if sum(1 for v in L if v is not None) >= n * 0.4:
            Ls, Rs = self._smooth1(self._fill(L), 3.0), self._smooth1(self._fill(R), 3.0)
            edges = [[round(a, 1), round(b, 1)] for a, b in zip(Ls, Rs)]
        return edges

    def corners_message(self):
        if not self.key:
            return {"t": "corners", "corners": [], "ref": None}
        return self.anal.report()

    def speed_message(self):
        return {"t": "speed", "cur": self.spd_cur if self.key else [], "last": self.spd_last, "best": self.spd_best,
                "lastTime": self.last_time, "bestTime": self.best_time}

    # ---------------------------------------------------------------- kimenet
    def coverage(self):
        if not self.key:
            return 0.0
        if self.own_laps or self.loaded_pts:
            return 1.0
        return sum(1 for d in self.other if d) / self.n

    def source(self):
        return "own" if self.own_laps else ("field" if (self.loaded_pts or self.done) else "learning")

    def sector_marks(self):
        s1 = statistics.median(self.s1) if self.s1 else None
        s2 = statistics.median(self.s2) if self.s2 else None
        return s1, s2

    def points(self):
        if self._cache is not None:
            return self._cache
        if self.own_laps:
            raw = [[self.own_sx[i] / self.own_n[i], self.own_sz[i] / self.own_n[i]] if self.own_n[i] else None
                   for i in range(self.n)]
            pts = smooth_closed(raw, sigma_bins=1.0, hampel_m=3.0)
        elif self.loaded_pts:
            pts = self.loaded_pts
        else:
            raw = [list(_median_xy(d)) if d else None for d in self.other]
            pts = smooth_closed(raw, sigma_bins=1.5) if self.coverage() > 0.6 else \
                [[round(p[0], 1), round(p[1], 1)] if p else None for p in raw]
        self._cache = pts
        return pts

    def save(self):
        if not self.persist or not self.key:
            return
        try:
            os.makedirs(MAP_DIR, exist_ok=True)
            s1, s2 = self.sector_marks()
            self._cache = None
            with open(self._path(), "w", encoding="utf-8") as f:
                json.dump({"ver": VER, "track": self.key[0], "length": self.length, "n": self.n, "bin": BIN,
                           "source": "own" if self.own_laps else "field", "own_laps": self.own_laps,
                           "s1": s1, "s2": s2, "pts": self.points(), "elev": self.extras()[0],
                           "edges": self.extras()[1], "gedges": self.gedges, "gpart": self._gpart_now(),
                           "gsign": self.gsign, "corners": self.anal.apexes or None,
                           "surf": {"cell": SURF_CELL, "c": [v for (ix, iz), c in list(self.surf.items()) if sum(c[1:]) >= 2
                                                             for v in (ix, iz, *c)]}},
                          f, separators=(",", ":"))
        except OSError:
            pass

    def message(self):
        s1, s2 = self.sector_marks()
        return {"t": "track", "track": self.key[0] if self.key else None, "length": getattr(self, "length", 0),
                "bin": BIN, "pts": self.points() if self.key else [], "s1": s1, "s2": s2,
                "coverage": round(self.coverage(), 3), "done": self.done,
                "source": self.source() if self.key else "learning", "ownLaps": getattr(self, "own_laps", 0),
                "elev": self.extras()[0] if self.key else None, "edges": self.extras()[1] if self.key else None,
                "edgeSrc": ("fixed" if self.gedges else getattr(self, "edge_src", None)) if self.key else None}
