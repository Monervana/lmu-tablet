"""Palyaterkep tanulasa (v2).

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
import os
import statistics
from collections import deque

HERE = os.path.dirname(os.path.abspath(__file__))
MAP_DIR = os.path.join(HERE, "palyak")
VER = 3                   # v3: box utca kiszurese (a v2 mezonyos terkepeket ujratanulja)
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
        self.version += 1
        if not self.persist or force:
            return
        try:
            with open(self._path(), encoding="utf-8") as f:
                d = json.load(f)
            if d.get("ver") != VER or d.get("n") != n:
                return                  # regi (v1) vagy mas hosszu mentes: ujratanul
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
        if self.own_laps or self.loaded_pts:
            return                          # mar van jobb forras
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
        if changed:
            self._cache = None
            if not self.done and self.coverage() >= DONE_COVERAGE and self.s1 and self.s2:
                self.done = True
                self.save()
                self.version += 1
            else:
                self._dirty += 1
                if self._dirty >= 8:        # tanulas kozben ~2 mp-enkent frissul a kep
                    self._dirty = 0
                    self.version += 1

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
        self.own_laps = min(OWN_MAX_LAPS, self.own_laps + 1)
        self.loaded_pts = None
        self.done = True
        self._cache = None
        self.save()
        self.version += 1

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
                           "s1": s1, "s2": s2, "pts": self.points()}, f, separators=(",", ":"))
        except OSError:
            pass

    def message(self):
        s1, s2 = self.sector_marks()
        return {"t": "track", "track": self.key[0] if self.key else None, "length": getattr(self, "length", 0),
                "bin": BIN, "pts": self.points() if self.key else [], "s1": s1, "s2": s2,
                "coverage": round(self.coverage(), 3), "done": self.done,
                "source": self.source() if self.key else "learning", "ownLaps": getattr(self, "own_laps", 0)}
