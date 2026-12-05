"""Session-felvetel es visszajatszas.

Felvetel: a tabletnek kuldott uzenetfolyam (slow, laps, track, speed, corners, ritkitott tel) idobelyeggel,
gzip-pel tomoritett szovegfajlba: soronkent  "<ido mp>\\t<json>". Az ido csak elo jatek kozben halad
(a menuben / szunetben toltott ido kimarad). Uj session (palya | auto | session) -> uj fajl.

Visszajatszas: a szerver ugyanezt az uzenetfolyamot kuldi a tabletnek a kert sebesseggel; ugraskor
elobb minden uzenettipus legutobbi allapotat kuldi el, igy minden ful azonnal a helyes kepet mutatja.
"""
import gzip
import json
import os
import threading
import time
import zlib
from bisect import bisect_right

HERE = os.path.dirname(os.path.abspath(__file__))
REC_DIR = os.path.join(HERE, "felvetelek")
EXT = ".lmurec"
VERSION = 1

# uzenettipusonkent a legkisebb ido ket felvett uzenet kozott (mp); ami nincs itt, az mind bekerul
MIN_GAP = {"tel": 0.1, "slow": 0.5, "speed": 5.0, "corners": 5.0}
SKIP = {"state", "err"}
STATE_TYPES = ("slow", "laps", "track", "speed", "corners", "tel")


class Recorder:
    def __init__(self, enabled=True):
        self.enabled = enabled
        self.f = None
        self.path = None
        self.key = None
        self.t = 0.0
        self.last_wall = None
        self.last_flush = 0.0
        self.last_type = {}
        self.last_corner_lap = None
        self.lock = threading.Lock()

    def session(self, key, label, initial=()):
        """Uj session kezdete: uj fajl; az `initial` uzenetek (pl. a palya) rogton bekerulnek."""
        if not self.enabled or key == self.key:
            return
        with self.lock:
            self._close()
            self.key = key
            self.t = 0.0
            self.last_wall = None
            self.last_type = {}
            self.last_corner_lap = None
            try:
                os.makedirs(REC_DIR, exist_ok=True)
                safe = "".join(c if c.isalnum() else "_" for c in (label or "session"))[:80]
                self.path = os.path.join(REC_DIR, time.strftime("%Y-%m-%d_%H-%M_") + safe + EXT)
                self.f = gzip.open(self.path, "wt", encoding="utf-8", compresslevel=6)
                head = {"t": "rec-head", "v": VERSION, "key": key, "label": label,
                        "started": time.strftime("%Y-%m-%d %H:%M")}
                self.f.write("0.00\t" + json.dumps(head, ensure_ascii=False) + "\n")
            except OSError:
                self.f = None
                return
        for typ, msg in initial:
            self.add(typ, msg, force=True)

    def add(self, typ, msg, force=False, obj=None):
        """Egy kimeno uzenet (json szoveg). Csak elo jatek kozben hivodik."""
        if self.f is None or typ in SKIP:
            return
        now = time.monotonic()
        with self.lock:
            if self.f is None:
                return
            if self.last_wall is not None:
                self.t += min(0.5, now - self.last_wall)     # szunet / menu -> legfeljebb 0.5 mp
            self.last_wall = now
            if not force:
                gap = MIN_GAP.get(typ)
                if typ == "corners" and obj is not None and obj.get("lastTime") != self.last_corner_lap:
                    gap = None                                 # korvege: mindig keruljon be
                if gap and self.t - self.last_type.get(typ, -1e9) < gap:
                    return
            if typ == "corners" and obj is not None:
                self.last_corner_lap = obj.get("lastTime")
            self.last_type[typ] = self.t
            try:
                self.f.write(f"{self.t:.2f}\t{msg}\n")
                if now - self.last_flush > 5:
                    self.last_flush = now
                    self.f.flush()
            except (OSError, ValueError):
                self.f = None

    def _close(self):
        if self.f is not None:
            try:
                self.f.close()
            except OSError:
                pass
        self.f = None

    def close(self):
        with self.lock:
            self._close()
            self.key = None


# ---------------------------------------------------------------- visszajatszas

_cache = {}          # fajl -> (mtime, adatok)
_cache_lock = threading.Lock()
BLOCK = 1500         # ennyi uzenet egy tomoritett blokkban (memoriatakarekossag: 6 oras futamnal is ~fajlmeret)


def _safe_path(name):
    name = os.path.basename(name or "")
    if not name.endswith(EXT):
        return None
    p = os.path.join(REC_DIR, name)
    return p if os.path.isfile(p) else None


class Rec:
    """Beolvasott felvetel: az uzenetek tomoritett blokkokban, a palya-uzenetek kulon (ritkak, de
    ugraskor messzirol is kellhetnek)."""

    def __init__(self):
        self.head, self.laps, self.best, self.dur = {}, [], None, 0.0
        self.blocks = []          # [(t_elso, t_utolso, zlib-adat)]
        self.tracks = []          # [(t, json)]
        self._bc = {}             # kicsomagolt blokkok (kis gyorsitotar)

    def block(self, i):
        b = self._bc.get(i)
        if b is None:
            rows = []
            for line in zlib.decompress(self.blocks[i][2]).decode("utf-8").split("\n"):
                if line:
                    ts, typ, js = line.split("\t", 2)
                    rows.append((float(ts), typ, js))
            if len(self._bc) > 3:
                self._bc.clear()
            b = self._bc[i] = rows
        return b


def load(name):
    p = _safe_path(name)
    if not p:
        return None
    mt = os.path.getmtime(p)
    with _cache_lock:
        c = _cache.get(p)
        if c and c[0] == mt:
            return c[1]
    r, buf, last_n, t_first = Rec(), [], 0, None

    def flush():
        nonlocal buf, t_first
        if buf:
            r.blocks.append((t_first, r.dur, zlib.compress("\n".join(buf).encode("utf-8"), 6)))
        buf, t_first = [], None
    try:
        with gzip.open(p, "rt", encoding="utf-8") as f:
            for line in f:
                ts, _, js = line.partition("\t")
                js = js.rstrip("\n")
                try:
                    t = float(ts)
                except ValueError:
                    continue
                # a tipus a json elejerol (gyors); teljes feldolgozas csak a ritka uzeneteknel
                if js.startswith('{"t": "'):
                    typ = js[7:js.find('"', 7)]
                else:
                    try:
                        typ = json.loads(js).get("t")
                    except ValueError:
                        continue                  # felbeszakadt utolso sor (pl. osszeomlas)
                if not js.endswith("}"):
                    continue
                if typ == "rec-head":
                    r.head = json.loads(js)
                    continue
                if typ == "laps":
                    try:
                        o = json.loads(js)
                    except ValueError:
                        continue
                    done = [x for x in o.get("laps", []) if x.get("time")]
                    if len(done) > last_n:
                        r.laps += [(t, x.get("n")) for x in done[last_n:]]
                        last_n = len(done)
                        valid = [x["time"] for x in done if not x.get("invalid") and not x.get("pit")]
                        r.best = min(valid) if valid else r.best
                if typ == "track":
                    r.tracks.append((t, js))
                    continue
                if t_first is None:
                    t_first = t
                r.dur = max(r.dur, t)
                buf.append(f"{t:.2f}\t{typ}\t{js}")
                if len(buf) >= BLOCK:
                    flush()
    except (OSError, EOFError, zlib.error):
        pass                                      # csonka fajl: ami beolvashato, az megy
    flush()
    with _cache_lock:
        if len(_cache) > 2:
            _cache.clear()
        _cache[p] = (mt, r)
    return r


_info = {}


def listing(active_path=None, active_t=None):
    """A felvetelek listaja (legujabb elol). A most irodo fajlt nem olvassuk be (folyamatosan valtozik)."""
    out = []
    try:
        names = [n for n in os.listdir(REC_DIR) if n.endswith(EXT)]
    except OSError:
        return out
    for n in names:
        p = os.path.join(REC_DIR, n)
        try:
            st = os.stat(p)
        except OSError:
            continue
        if active_path and os.path.abspath(p) == os.path.abspath(active_path):
            label, started = n, None
            try:
                with gzip.open(p, "rt", encoding="utf-8") as f:
                    h = json.loads(f.readline().partition("\t")[2])
                    label, started = h.get("label") or n, h.get("started")
            except (OSError, EOFError, ValueError):
                pass
            out.append({"name": n, "label": label, "started": started, "dur": round(active_t or 0, 1),
                        "laps": None, "best": None, "size": st.st_size, "recording": True})
            continue
        key = (st.st_mtime, st.st_size)
        if _info.get(p, (None,))[0] != key:
            d = load(n)
            if not d:
                continue
            _info[p] = (key, {"name": n, "label": d.head.get("label") or n, "started": d.head.get("started"),
                              "dur": round(d.dur, 1), "laps": len(d.laps), "best": d.best})
        out.append(dict(_info[p][1], size=st.st_size, recording=False))
    out.sort(key=lambda x: x["name"], reverse=True)
    return out


def play(write, name, t0=0.0, speed=1.0, paused=False):
    """Visszajatszas egy SSE kapcsolatra. `write(str)` kuld egy json uzenetet; kivetelre leall."""
    d = load(name)
    if not d or not d.blocks:
        write(json.dumps({"t": "rec", "error": "nincs ilyen felvétel"}))
        return
    dur = d.dur
    speed = max(0.25, min(32.0, speed))
    t0 = max(0.0, min(dur, t0))
    write(json.dumps({"t": "rec", "name": os.path.basename(name), "label": d.head.get("label"),
                      "started": d.head.get("started"), "dur": dur, "pos": t0,
                      "laps": [[round(t, 1), n] for t, n in d.laps], "speed": speed, "paused": paused}))
    write(json.dumps({"t": "state", "s": "live"}))
    # allapot-visszaallitas: minden tipus legutobbi uzenete az ugrasi pont elott (visszafele keresve)
    bi = max(0, bisect_right([b[0] for b in d.blocks], t0) - 1)
    latest = {}
    k = bisect_right([t for t, _ in d.tracks], t0) - 1
    if k >= 0:
        latest["track"] = d.tracks[k][1]
    elif d.tracks:
        latest["track"] = d.tracks[0][1]
    for j in range(bi, max(-1, bi - 40), -1):
        for t, typ, js in reversed(d.block(j)):
            if t <= t0 and typ not in latest:
                latest[typ] = js
        if len(latest) >= len(STATE_TYPES):
            break
    for typ in ("track", "laps", "speed", "corners", "slow", "tel"):
        if typ in latest:
            write(latest[typ])
    tracks = [x for x in d.tracks if x[0] > t0]
    start = time.monotonic()
    last_pos = 0.0
    j, rows = bi, d.block(bi)
    i = bisect_right([r[0] for r in rows], t0)
    while True:
        now = time.monotonic()
        pos = t0 if paused else t0 + (now - start) * speed
        if not paused:
            while True:
                if i >= len(rows):
                    if j + 1 >= len(d.blocks):
                        break
                    j, i = j + 1, 0
                    rows = d.block(j)
                    continue
                if rows[i][0] > pos:
                    break
                while tracks and tracks[0][0] <= rows[i][0]:
                    write(tracks.pop(0)[1])
                write(rows[i][2])
                i += 1
        if now - last_pos >= 0.25:
            last_pos = now
            end = pos >= dur
            write(json.dumps({"t": "rec", "pos": round(min(pos, dur), 2), "end": end}))
            if end and not paused:
                paused, t0 = True, dur
        if paused:
            time.sleep(0.25)
        else:
            nxt = rows[i][0] if i < len(rows) else dur
            time.sleep(max(0.005, min(0.1, (nxt - pos) / speed)))
