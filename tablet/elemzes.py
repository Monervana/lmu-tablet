"""Kanyaronkenti korelemzes a sajat autobol.

A palya 4 m-es szakaszaira (bin) korkent rogzitjuk: mikor ert oda az auto (a kor kezdete ota),
mekkora volt a sebessege, a gaz- es a fekallas. A legjobb (ervenyes) korbol felismerjuk a kanyarokat
(sebesseg-minimumok), a kort kanyar-zonakra bontjuk (a ket kanyar kozotti leggyorsabb pontnal),
es zonankent osszevetjuk az utolso / a mostani kort a legjobbal: ido, fekpont, minimum-sebesseg,
teljes gaz pontja. A zonak ideje osszeadva a teljes koridő, igy a kulonbsegek is osszeadodnak.
"""
import json
import math
import time

MIN_DROP = 18.0        # km/h: ennyivel lassabb a csucspont az elotte levo 240 m maximumanal = kanyar
APEX_WIN = 25          # bin (100 m): a minimum ennyi szakaszon belul a legkisebb
MERGE = 20             # bin: ennel kozelebbi csucspontokbol egy kanyar
BRAKE_ON = 0.15
FULL_THR = 0.95
COMPLETE = 0.85        # a kor szakaszainak ennyi resze kell, hogy osszehasonlithato legyen


def _smooth(vals, sigma=2.0):
    n = len(vals)
    r = int(sigma * 3)
    w = [math.exp(-(d * d) / (2 * sigma * sigma)) for d in range(-r, r + 1)]
    ws = sum(w)
    return [sum(w[d + r] * vals[(i + d) % n] for d in range(-r, r + 1)) / ws for i in range(n)]


def _fill(arr):
    n = len(arr)
    idx = [i for i, v in enumerate(arr) if v is not None]
    if not idx:
        return None
    out = list(arr)
    for k, a in enumerate(idx):
        b = idx[(k + 1) % len(idx)]
        gap = (b - a) % n or n
        for j in range(1, gap):
            out[(a + j) % n] = arr[a] + (arr[b] - arr[a]) * j / gap
    return out


# a korgorbe tovabbi csatornai: szakaszonkent atlag (steer, glat, glon, off), minimum (gear), "volt-e" (abs, tc)
AVG_CH = ("steer", "glat", "glon", "off", "bal")
BAL_MIN = 12           # ennyi minta kell egy kanyarfazis egyensuly-ertekehez


class Lap:
    """Egy kor szakaszonkenti adatai."""
    __slots__ = ("t", "v", "thr", "brk", "time", "valid", "n", "gear", "abs", "tc", "sums", "cnt", "lapno", "pit",
                 "clock")

    def __init__(self, n):
        self.n = n
        self.t = [None] * n      # mp a kor kezdete ota, a szakaszba lepeskor
        self.v = [None] * n      # km/h
        self.thr = [None] * n    # 0..1 (a szakaszon belul a legkisebb)
        self.brk = [None] * n    # 0..1 (a szakaszon belul a legnagyobb)
        self.gear = [None] * n
        self.abs = [0] * n
        self.tc = [0] * n
        self.sums = {k: [0.0] * n for k in AVG_CH}
        self.cnt = {k: [0] * n for k in AVG_CH}
        self.time = None
        self.valid = True
        self.lapno = None
        self.pit = False
        self.clock = None

    def filled(self):
        return sum(1 for x in self.t if x is not None) / self.n

    def finalize(self, lap_time):
        """Hezagok kitoltese; a t tomb monoton, 0-tol (celvonal) a koridőig - NEM korkorosen
        (a kor eleje 0-hoz, a vege a koridőhoz igazodik)."""
        self.time = lap_time
        n = self.n
        t = list(self.t)
        t[0] = 0.0
        known = [i for i in range(n) if t[i] is not None] + [n]
        vals = {i: t[i] for i in known[:-1]}
        vals[n] = lap_time
        for a, b in zip(known, known[1:]):
            for j in range(a + 1, b):
                t[j] = vals[a] + (vals[b] - vals[a]) * (j - a) / (b - a)
        for i in range(1, n):
            if t[i] < t[i - 1]:
                t[i] = t[i - 1]
            if t[i] > lap_time:
                t[i] = lap_time
        self.t = t
        self.v = _fill(self.v) or self.v
        self.thr = _fill(self.thr) or self.thr
        self.brk = _fill(self.brk) or self.brk
        return True

    def at(self, b):
        """Az idő a b. szakasz elejen (b == n: a koridő)."""
        return self.time if b >= self.n else self.t[b]


class LapAnalyzer:
    def __init__(self, n, bin_m, corners=None):
        self.n, self.bin = n, bin_m
        self.traces = []          # [(meta, json)] - a session korgorbei (a Gorbek fulnek)
        self.new_traces = []      # meg ki nem kuldott korgorbe-uzenetek
        self._trace_id = 0
        self.cur = Lap(n)
        self.last = self.best = self.prev_best = None
        self.apexes = list(corners) if corners else []    # kanyar-csucspontok (bin), a mentesbol is
        self.zones = []                                   # [(kezdo bin, zaro bin, csucspont bin)]
        self.ver = 0
        self.bal_acc = {}         # kanyar (0..) -> [[osszeg, db] x 3 fazis] a session koreibol
        self.bal_laps = 0
        self.new_corners = False
        self._prev = None
        if self.apexes:
            self._make_zones(None)

    # ------------------------------------------------------------ mintak
    def start_lap(self):
        self.cur = Lap(self.n)
        self._prev = None
        self.ver += 1

    def invalidate(self):
        self.cur.valid = False

    def sample(self, s, t_lap, kmh, thr, brk, ext=None):
        """s: kor menti tavolsag (m, folytonos); a szakaszhatarok athaladasi idejet interpolaljuk."""
        c, n, L = self.cur, self.n, self.n * self.bin
        s %= L
        b = int(s / self.bin) % n
        prev = self._prev
        if prev is not None:
            ps, pt = prev
            ds = (s - ps) % L
            if 0 < ds < L / 4:                         # elore haladtunk (nem visszafele / nem ugras)
                k0 = int(ps / self.bin) + 1            # az elso atlepett hatar
                k1 = int((ps + ds) / self.bin)
                for k in range(k0, k1 + 1):
                    kb = k % n
                    if c.t[kb] is None and kb != 0:     # a 0. hatar a korvaltas (ott 0)
                        f = (k * self.bin - ps) / ds
                        c.t[kb] = round(pt + (t_lap - pt) * f, 4)
                        self.ver += 1
                self._prev = (s, t_lap)
            elif ds >= L / 4:
                self._prev = (s, t_lap) if (ps - s) % L > L / 4 else prev    # ugras: ujrakezdes; visszacsuszas: varunk
        else:
            self._prev = (s, t_lap)
        c.v[b] = round(kmh, 1)
        c.thr[b] = thr if c.thr[b] is None else min(c.thr[b], thr)
        c.brk[b] = brk if c.brk[b] is None else max(c.brk[b], brk)
        if ext:
            for k in AVG_CH:
                x = ext.get(k)
                if x is not None:
                    c.sums[k][b] += x
                    c.cnt[k][b] += 1
            g = ext.get("gear")
            if g is not None and g > 0:
                c.gear[b] = g if c.gear[b] is None else min(c.gear[b], g)
            if ext.get("abs"):
                c.abs[b] = 1
            if ext.get("tc"):
                c.tc[b] = 1

    def finish_lap(self, lap_time, valid, lapno=None, pit=False):
        """Korvaltaskor. Visszaadja, hogy a kor bekerult-e (eleg teljes volt)."""
        c = self.cur
        c.valid = c.valid and valid
        if c.filled() < COMPLETE or not lap_time or lap_time <= 0 or not c.finalize(lap_time):
            self.start_lap()
            return False
        c.lapno, c.pit = lapno, pit
        self._add_trace(c)
        self.ensure_zones()
        if self.zones and not pit:                 # a kanyarok egyensulya a session koreibol (box nelkul)
            for k, z in enumerate(self.zones):
                acc = self.bal_acc.setdefault(k, [[0.0, 0], [0.0, 0], [0.0, 0]])
                for a, (sm, cn) in zip(acc, self._bal_sums(c, z)):
                    a[0] += sm
                    a[1] += cn
            self.bal_laps += 1
        self.last = c
        if c.valid and (self.best is None or lap_time < self.best.time):
            self.prev_best, self.best = self.best, c
            if not self.apexes:
                self._detect(c)
        self.start_lap()
        return True

    # ------------------------------------------------------------ korgorbe
    def _add_trace(self, lap):
        """A kor teljes gorbeje (4 m-es szakaszok) tomoren: ido ms, km/h*10, gaz/fek %, kormany %,
        fokozat, G*100, ABS/TC (0/1), oldaleltolas dm."""
        n = lap.n

        def avg(k, scale):
            out = []
            for i in range(n):
                cn = lap.cnt[k][i]
                out.append(round(lap.sums[k][i] / cn * scale) if cn else None)
            filled = _fill(out)
            return [None if x is None else round(x) for x in filled] if filled else None

        self._trace_id += 1
        gear = _fill([float(g) if g else None for g in lap.gear])
        meta = {"id": self._trace_id, "lap": lap.lapno, "time": round(lap.time, 3), "valid": lap.valid,
                "pit": lap.pit, "clock": time.strftime("%H:%M")}
        tr = dict(meta, t="trace", n=n, bin=self.bin,
                  s=[round(x * 1000) for x in lap.t],
                  v=[None if x is None else round(x * 10) for x in lap.v],
                  thr=[None if x is None else round(x * 100) for x in lap.thr],
                  brk=[None if x is None else round(x * 100) for x in lap.brk],
                  st=avg("steer", 100), la=avg("glat", 100), lo=avg("glon", 100), off=avg("off", 10),
                  g=[None if x is None else round(x) for x in gear] if gear else None,
                  bal=[round(lap.sums["bal"][i] / lap.cnt["bal"][i] * 10) if lap.cnt["bal"][i] else None
                       for i in range(n)],
                  abs=lap.abs, tc=lap.tc)
        js = json.dumps(tr, separators=(",", ":"))
        self.traces.append((meta, js))
        if len(self.traces) > 400:          # nagyon hosszu session: a legregebbiek kiesnek a memoriabol
            self.traces.pop(0)
        self.new_traces.append(tr)

    def trace_list(self):
        return [m for m, _ in self.traces]

    def trace_json(self, tid):
        for m, js in self.traces:
            if m["id"] == tid:
                return js
        return None

    # ------------------------------------------------------------ kanyarok
    def _detect(self, lap):
        v = _smooth(lap.v, 2.0)
        n = self.n
        cand = []
        for i in range(n):
            if any(v[(i + d) % n] < v[i] for d in range(-APEX_WIN, APEX_WIN + 1) if d):
                continue
            before = max(v[(i - d) % n] for d in range(1, 61))
            if before - v[i] >= MIN_DROP:
                cand.append(i)
        apexes = []
        for i in cand:
            if apexes and (i - apexes[-1]) % n < MERGE:
                if v[i] < v[apexes[-1]]:
                    apexes[-1] = i
                continue
            apexes.append(i)
        if len(apexes) > 1 and (apexes[0] - apexes[-1]) % n < MERGE:
            if v[apexes[0]] > v[apexes[-1]]:
                apexes.pop(0)
            else:
                apexes.pop()
        self.apexes = apexes
        self.new_corners = True
        self._make_zones(v)

    def _make_zones(self, v):
        """Zonahatar: a ket egymast koveto csucspont kozott a leggyorsabb pont (a referencia korbol)."""
        n, a = self.n, self.apexes
        if not a:
            self.zones = []
            return
        if v is None:
            self.zones = []           # a mentett csucspontokhoz a hatarokat az elso referencia-korbol szamoljuk
            return
        bounds = []
        for k in range(len(a)):
            p, q = a[k], a[(k + 1) % len(a)]
            span = (q - p) % n or n
            best_j, best_v = p, -1
            for j in range(1, span):
                vv = v[(p + j) % n]
                if vv > best_v:
                    best_v, best_j = vv, (p + j) % n
            bounds.append(best_j)
        # a k. kanyar zonaja: az elotte levo hatartol a sajat hatarig
        self.zones = [(bounds[k - 1], bounds[k], a[k]) for k in range(len(a))]
        self.bal_acc, self.bal_laps = {}, 0

    def ensure_zones(self):
        if self.apexes and not self.zones:
            ref = self.best or self.last
            if ref:
                self._make_zones(_smooth(ref.v, 2.0))

    # ------------------------------------------------------------ osszevetes
    def _zone_time(self, lap, z, upto=None):
        s, e, _ = z
        n = self.n
        if upto is not None:         # a mostani kor: csak a mar teljesen megtett zona
            ts, te = lap.t[s], lap.t[e]
            if ts is None or te is None or (s < e and not (te >= ts)):
                return None
        if s < e:
            a, b = lap.at(s), lap.at(e)
            return None if a is None or b is None else b - a
        # a zona atnyulik a celvonalon: a kor vege + a kor eleje
        a, b = lap.at(s), lap.at(e)
        if a is None or b is None or lap.time is None:
            return None
        return (lap.time - a) + b

    def _bal_sums(self, lap, z):
        """A kanyar-zona egyensuly-mintai fazisonkent: [[osszeg, db]] x 3 (bemenet / kozep / kijarat)."""
        s, e, _ = z
        n = self.n
        out = [[0.0, 0], [0.0, 0], [0.0, 0]]
        for j in range((e - s) % n or n):
            b = (s + j) % n
            c = lap.cnt["bal"][b]
            if not c:
                continue
            brk, thr = lap.brk[b] or 0.0, lap.thr[b] if lap.thr[b] is not None else 0.0
            ph = out[0 if brk >= 0.1 else 2 if thr >= 0.6 else 1]
            ph[0] += lap.sums["bal"][b]
            ph[1] += c
        return out

    @staticmethod
    def _bal_avg(sums):
        return [round(sm / c, 2) if c >= BAL_MIN else None for sm, c in sums]

    def _metrics(self, lap, z):
        s, e, apex = z
        n = self.n
        span = (e - s) % n or n
        bins = [(s + j) % n for j in range(span)]
        pre = [b for b in bins if (apex - b) % n <= (apex - s) % n]          # a csucspontig
        brake = None
        for b in pre:
            if lap.brk[b] is not None and lap.brk[b] >= BRAKE_ON:
                brake = ((apex - b) % n) * self.bin
                break
        near = [((apex + d) % n, lap.v[(apex + d) % n]) for d in range(-15, 16) if lap.v[(apex + d) % n] is not None]
        vmin = full = None
        if near:
            bmin, vmin = min(near, key=lambda x: x[1])
            # teljes gaz: a tenyleges legkisebb sebesseg utan az elso teljes gazos szakasz (a zonan belul)
            start = (bmin - s) % n
            for j in range(start, span):
                b = (s + j) % n
                if lap.thr[b] is not None and lap.thr[b] >= FULL_THR:
                    full = ((b - apex) % n if (b - apex) % n < n // 2 else (b - apex) % n - n) * self.bin
                    break
        return {"brake": None if brake is None else round(brake), "vmin": None if vmin is None else round(vmin),
                "full": None if full is None else round(full), "bal": self._bal_avg(self._bal_sums(lap, z))}

    def _loss(self, lap, ref, live=False):
        """Szakaszonkenti idoveszteseg (ms, + = lassabb) simitva; az elo kornel csak a megtett resz."""
        n = self.n
        raw = [None] * n
        for b in range(n):
            nb = b + 1
            a1, a2 = lap.t[b], (lap.t[nb] if nb < n else lap.time)
            r1, r2 = ref.t[b], ref.at(nb)
            if None in (a1, a2, r1, r2):
                continue
            raw[b] = (a2 - a1) - (r2 - r1)
        have = [i for i, x in enumerate(raw) if x is not None]
        if len(have) < 10:
            return None
        sm = _smooth([x if x is not None else 0.0 for x in raw], 4.0)
        return [None if raw[i] is None and live else round(sm[i] * 1000, 1) for i in range(n)]

    def report(self):
        self.ensure_zones()
        ref = self.best
        ref_kind = "best"
        if ref is not None and self.last is ref and self.prev_best is not None:
            ref, ref_kind = self.prev_best, "prev"       # az utolso kor lett a legjobb: az elozo legjobbhoz
        out = {"t": "corners", "ref": ref_kind if ref else None,
               "refTime": ref.time if ref else None, "bestTime": self.best.time if self.best else None,
               "lastTime": self.last.time if self.last else None,
               "lastValid": self.last.valid if self.last else None,
               "lastIsBest": self.last is not None and self.last is self.best,
               "bin": self.bin, "corners": [], "lossLast": None, "lossCur": None, "balLaps": self.bal_laps}
        if not self.zones:
            return out
        cur = self.cur
        for k, z in enumerate(self.zones):
            s, e, apex = z
            row = {"k": k + 1, "apex": apex * self.bin, "from": s * self.bin, "to": e * self.bin,
                   "bal": self._bal_avg(self.bal_acc[k]) if k in self.bal_acc else None}
            if ref:
                rt = self._zone_time(ref, z)
                row["ref"] = dict(self._metrics(ref, z), time=None if rt is None else round(rt, 3))
                for name, lap, live in (("last", self.last, False), ("cur", cur, True)):
                    if lap is None or (not live and lap is ref):
                        continue
                    if live:
                        # a zona akkor kesz, ha mar tulhaladtunk a vegen ebben a korben
                        if cur.t[e] is None:
                            continue
                        if e < s:              # a celvonalon atnyulo zona: az elozo kor vege + ennek az eleje
                            if self.last is None or self.last.t[s] is None:
                                continue
                            lt = (self.last.time - self.last.t[s]) + cur.t[e]
                        else:
                            if cur.t[s] is None:
                                continue
                            lt = cur.t[e] - cur.t[s]
                    else:
                        lt = self._zone_time(lap, z)
                    if lt is None:
                        continue
                    m = self._metrics(lap, z)
                    m["time"] = round(lt, 3)
                    m["dt"] = None if rt is None else round(lt - rt, 3)
                    row[name] = m
            out["corners"].append(row)
        if ref:
            if self.last is not None and self.last is not ref:
                out["lossLast"] = self._loss(self.last, ref)
            out["lossCur"] = self._loss(cur, ref, live=True)
        return out
