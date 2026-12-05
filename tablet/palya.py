"""Palyaterkep tanulasa a mezony mozgasabol.

Az LMU shared memory nem tartalmazza a palya rajzat, csak minden auto
vilagkoordinatajat (mPos) es a korben megtett tavot (mLapDist). Ebbol a
palyat 4 m-es szakaszokra (binekre) osztva, a szakaszon athaladt autok
atlagos poziciojabol rajzoljuk ki. A szektorhatarokat abbol tanuljuk, hogy
hol valt az autok mSector erteke. A kesz terkepet palyankent elmentjuk
(palyak\\*.json), igy legkozelebb azonnal megvan.
"""
import json
import os
import statistics

HERE = os.path.dirname(os.path.abspath(__file__))
MAP_DIR = os.path.join(HERE, "palyak")
BIN = 4.0               # meter / szakasz
MAX_SAMPLES = 25        # ennyi minta utan a szakasz atlaga mar nem valtozik
DONE_COVERAGE = 0.97


class TrackMap:
    def __init__(self, persist=True):
        self.key = None
        self.version = 0
        self.persist = persist      # demo modban nem ment es nem tolt

    def _path(self):
        track, length = self.key
        safe = "".join(c if c.isalnum() else "_" for c in track)[:60]
        return os.path.join(MAP_DIR, f"{safe}_{length}.json")

    def ensure(self, track, length):
        """Uj palya/hossz eseten ujrakezd (vagy betolti a mentett terkepet)."""
        if length <= 0:
            return
        key = (track, int(round(length)))
        if key == self.key:
            return
        self.key = key
        self.length = length
        n = int(length / BIN) + 1
        self.n = n
        self.sx = [0.0] * n
        self.sz = [0.0] * n
        self.cnt = [0] * n
        self.s1, self.s2 = [], []
        self.prev_sector = {}
        self.done = False
        self.version += 1
        if not self.persist:
            return
        try:
            with open(self._path(), encoding="utf-8") as f:
                d = json.load(f)
            if d.get("n") == n:
                for i, p in enumerate(d["pts"]):
                    if p:
                        self.sx[i], self.sz[i], self.cnt[i] = p[0], p[1], MAX_SAMPLES
                self.s1 = [d["s1"]] * 5 if d.get("s1") else []
                self.s2 = [d["s2"]] * 5 if d.get("s2") else []
                self.done = True
        except (OSError, ValueError, KeyError, IndexError):
            pass

    def feed(self, vehs):
        """Egy scoring-keret (4 Hz) osszes autoja."""
        if not self.key:
            return
        if self.done and len(self.s1) >= 5 and len(self.s2) >= 5:
            self._sectors(vehs)
            return
        changed = False
        for v in vehs:
            if v["inPits"] or v["control"] < 0 or v["finish"] >= 2 or v["spd"] < 5:
                continue
            ld = v["lapDist"]
            if not (0 <= ld <= self.length + BIN):
                continue
            b = int(ld / BIN) % self.n
            c = self.cnt[b]
            if c >= MAX_SAMPLES:
                continue
            self.sx[b] = (self.sx[b] * c + v["x"]) / (c + 1)
            self.sz[b] = (self.sz[b] * c + v["z"]) / (c + 1)
            self.cnt[b] = c + 1
            changed = True
        self._sectors(vehs)
        if changed and not self.done and self.coverage() >= DONE_COVERAGE and self.s1 and self.s2:
            self.done = True
            self.save()
            self.version += 1
        elif changed:
            self._dirty = getattr(self, "_dirty", 0) + 1
            if self._dirty >= 8:          # tanulas kozben ~2 mp-enkent frissul a kep
                self._dirty = 0
                self.version += 1

    def _sectors(self, vehs):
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

    def coverage(self):
        return sum(1 for c in self.cnt if c) / self.n if self.key else 0.0

    def sector_marks(self):
        s1 = statistics.median(self.s1) if self.s1 else None
        s2 = statistics.median(self.s2) if self.s2 else None
        return s1, s2

    def save(self):
        if not self.persist:
            return
        try:
            os.makedirs(MAP_DIR, exist_ok=True)
            s1, s2 = self.sector_marks()
            with open(self._path(), "w", encoding="utf-8") as f:
                json.dump({"track": self.key[0], "length": self.length, "n": self.n, "bin": BIN,
                           "s1": s1, "s2": s2, "pts": self.points()}, f, separators=(",", ":"))
        except OSError:
            pass

    def points(self):
        return [[round(self.sx[i], 1), round(self.sz[i], 1)] if self.cnt[i] else None for i in range(self.n)]

    def message(self):
        s1, s2 = self.sector_marks()
        return {"t": "track", "track": self.key[0] if self.key else None, "length": getattr(self, "length", 0),
                "bin": BIN, "pts": self.points() if self.key else [], "s1": s1, "s2": s2,
                "coverage": round(self.coverage(), 3), "done": self.done}
