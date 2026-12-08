"use strict";
// Terkep ful: a palya (tanult kozepvonal + hasznalt aszfaltsav), szektorzaszlok, autok valodi
// oldalpoziciojaval; Teljes nezet es Koveto nagyitas nyomvonalakkal (ki milyen ivet megy).

(() => {
  const CLS_COLOR = { HY: "#e5484d", P2: "#3e7bfa", P3: "#8e4ec6", GTE: "#30a46c", GT3: "#30a46c" };
  const SEC_BASE = ["#c9d2e3", "#aab6cc", "#8f9bb3"];   // S1, S2, S3 alapszin (vonalas nezet)
  const ASPHALT = ["#4a5163", "#444b5c", "#3e4555"];    // S1, S2, S3 aszfalt (szeles nezet)
  const TRAIL_MS = 5000;

  let track = null;          // {pts, nx, nz, n, L, bin, s1, s2, edges, done, coverage, key}
  const cars = new Map();    // id -> {ld, spd, t, x, z, place, cls, num, fl, dispLd, off, trail[]}
  let flags = { sy: [false, false, false], fcy: false, raw: [] };
  let visible = false;
  let view = { rot: 0, flip: false, label: "num", only: "all", mode: "full", zoom: 3, headUp: true };
  let geo = null;
  let ctx = null, W = 0, H = 0, DPR = 1;
  let lastTrail = 0;

  // ------------------------------------------------------------ beallitasok palyankent
  const optKey = () => "map:" + (track ? track.key : "");
  function loadView() {
    try { Object.assign(view, JSON.parse(localStorage.getItem(optKey()) || "{}")); } catch (e) { /* - */ }
    syncControls();
  }
  function saveView() { try { localStorage.setItem(optKey(), JSON.stringify(view)); } catch (e) { /* - */ } geo = null; syncControls(); }
  function syncControls() {
    $("#m-label").value = view.label;
    $("#m-only").value = view.only;
    $("#m-flip").classList.toggle("on", view.flip);
    $("#m-mode").textContent = T(view.mode === "follow" ? "◎ Követő nézet" : "▣ Teljes pálya");
    $("#m-mode").classList.toggle("on", view.mode === "follow");
    $("#m-zoomrow").style.display = view.mode === "follow" ? "" : "none";
    $("#m-head").classList.toggle("on", view.headUp);
    $("#m-raw").classList.toggle("on", !!view.raw);
  }

  // ------------------------------------------------------------ palya-adat
  function setTrack(m) {
    const n = m.pts.length;
    if (!n) { track = null; return; }
    const raw = m.pts;
    const pts = new Array(n);
    const filled = [];
    raw.forEach((p, i) => { if (p) filled.push(i); });
    const gapOk = m.coverage > 0.9 ? n : 8;
    for (let k = 0; k < filled.length; k++) {
      const a = filled[k], b = filled[(k + 1) % filled.length];
      pts[a] = raw[a];
      const gap = (b - a + n) % n;
      if (gap > 1 && gap <= gapOk) {
        for (let j = 1; j < gap; j++) {
          const f = j / gap;
          pts[(a + j) % n] = [raw[a][0] + (raw[b][0] - raw[a][0]) * f, raw[a][1] + (raw[b][1] - raw[a][1]) * f];
        }
      }
    }
    // bal oldali normalisok (a haladasi iranyhoz kepest) - ugyanugy, mint a szerveren
    const nx = new Float32Array(n), nz = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const a = pts[(i - 2 + n) % n], b = pts[(i + 2) % n];
      if (!a || !b) continue;
      const tx = b[0] - a[0], tz = b[1] - a[1], l = Math.hypot(tx, tz) || 1;
      nx[i] = -tz / l; nz[i] = tx / l;
    }
    const key = `${m.track}|${Math.round(m.length)}`;
    const changedKey = !track || track.key !== key;
    track = { pts, nx, nz, n, L: m.length, bin: m.bin, s1: m.s1, s2: m.s2, done: m.done, coverage: m.coverage,
              edges: m.edges, elev: m.elev, key, full: filled.length === n };
    geo = null;
    if (changedKey) loadView();
    const src = m.source === "own" ? T("Pálya: saját tiszta körödből ✓ ({n} kör)", { n: m.ownLaps })
      : m.source === "field" ? T("Pálya: a mezőnyből – egy tiszta saját kör pontosítja")
        : T("Feltérképezés a mezőnyből: {p}%", { p: Math.round(m.coverage * 100) });
    $("#m-learn").textContent = src;
    $("#m-learn").className = "lbl" + (m.source === "own" ? " ok" : "");
    $("#m-width").textContent = T(!m.edges ? "Aszfaltsáv: tanulás alatt (1-2 kör)"
      : m.edgeSrc === "fixed" ? "Pályahatár: a játék pályaadataiból, rögzítve ✓"
      : m.edgeSrc === "game" ? "Pályahatár: a játék pályaadataiból (még gyűjt)"
      : "Aszfaltsáv: a forgalomból tanulva ✓");
    App.trackData = track;                // a 3D nezet is ebbol dolgozik
  }

  function binAt(ld) {
    const n = track.n;
    return ((Math.round(ld / track.bin) % n) + n) % n;
  }
  function posAt(ld) {
    if (!track) return null;
    const n = track.n;
    let f = ((ld / track.bin) % n + n) % n;
    const i = Math.floor(f), j = (i + 1) % n;
    f -= i;
    const a = track.pts[i], b = track.pts[j];
    if (!a) return b || null;
    if (!b) return a;
    return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
  }
  // az auto oldaleltolasa a kozepvonaltol (a lapDist koruli +-8 szakaszon a legkozelebbi pont)
  function lateral(c) {
    if (!track || !track.full) return 0;
    const n = track.n, h = binAt(c.ld);
    let best = 1e18, bb = h;
    for (let d = -8; d <= 8; d++) {
      const i = (h + d + n) % n, p = track.pts[i];
      const dd = (c.x - p[0]) ** 2 + (c.z - p[1]) ** 2;
      if (dd < best) { best = dd; bb = i; }
    }
    if (best > 30 * 30) return 0;
    const p = track.pts[bb];
    return (c.x - p[0]) * track.nx[bb] + (c.z - p[1]) * track.nz[bb];
  }

  // ------------------------------------------------------------ kepernyo
  function resize() {
    const c = $("#map");
    const r = c.getBoundingClientRect();
    DPR = Math.min(3, window.devicePixelRatio || 1);
    W = r.width; H = r.height;
    c.width = Math.round(W * DPR); c.height = Math.round(H * DPR);
    ctx = c.getContext("2d");
    geo = null;
  }

  function rotPt(x, z) {
    let u = x, v = -z;
    for (let k = 0; k < view.rot; k++) [u, v] = [-v, u];
    if (view.flip) u = -u;
    return [u, v];
  }

  function makeFullGeo() {
    const src = [];
    if (track) track.pts.forEach((p) => p && src.push(p));
    else cars.forEach((c) => src.push([c.x, c.z]));
    if (src.length < 2 || W < 50) return null;
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const [x, z] of src) {
      const [u, v] = rotPt(x, z);
      x0 = Math.min(x0, u); x1 = Math.max(x1, u); y0 = Math.min(y0, v); y1 = Math.max(y1, v);
    }
    const pad = 34;
    const s = Math.min((W - 2 * pad) / Math.max(1, x1 - x0), (H - 2 * pad) / Math.max(1, y1 - y0));
    return { s, ox: (W - (x1 - x0) * s) / 2 - x0 * s, oy: (H - (y1 - y0) * s) / 2 - y0 * s, ang: 0 };
  }

  let headAng = null, headT = 0;
  // koveto nezet: a sajat auto kozepen, opcionalisan a haladasi irany felfele
  function makeFollowGeo(me) {
    if (!me || !me.disp) return makeFullGeo();
    const s = view.zoom;
    const [u, v] = rotPt(me.disp[0], me.disp[1]);
    let ang = 0;
    if (view.headUp && track && track.full && me.dispLd != null) {
      // irany egy ~28 m-es folytonos szakaszbol (nem 4 m-es lepcsokbol), idoben simitva
      const p = posAt(me.dispLd - 10), q = posAt(me.dispLd + 18);
      if (p && q) {
        const [pu, pv] = rotPt(p[0], p[1]), [qu, qv] = rotPt(q[0], q[1]);
        const want = -Math.PI / 2 - Math.atan2(qv - pv, qu - pu);   // a haladasi irany legyen felfele
        const now = performance.now(), dt = headT ? Math.min(0.1, (now - headT) / 1000) : 1;
        headT = now;
        if (headAng == null) headAng = want;
        else {
          let d = want - headAng;
          d = Math.atan2(Math.sin(d), Math.cos(d));                   // legrovidebb forgas
          headAng += d * (1 - Math.exp(-dt / 0.3));
        }
        ang = headAng;
      }
    } else headAng = null;
    return { s, ox: W / 2 - u * s, oy: H * 0.62 - v * s, ang, cx: W / 2, cy: H * 0.62 };
  }

  function scr(p) {
    const [u, v] = rotPt(p[0], p[1]);
    let x = geo.ox + u * geo.s, y = geo.oy + v * geo.s;
    if (geo.ang) {
      const c = Math.cos(geo.ang), s = Math.sin(geo.ang), dx = x - geo.cx, dy = y - geo.cy;
      x = geo.cx + dx * c - dy * s; y = geo.cy + dx * s + dy * c;
    }
    return [x, y];
  }
  const edgePt = (i, off) => [track.pts[i][0] + track.nx[i] * off, track.pts[i][1] + track.nz[i] * off];

  // ------------------------------------------------------------ rajzolas
  function draw(now) {
    if (!ctx) resize();
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.clearRect(0, 0, W, H);
    const list = updateCars(now);
    const me = list.find((c) => c.fl & 1);
    if (view.mode === "follow") geo = makeFollowGeo(me);
    else if (!(geo && geo.full)) { geo = makeFullGeo(); if (geo) geo.full = true; }
    if (!geo) {
      ctx.fillStyle = "rgba(154,163,178,.8)";
      ctx.font = "600 15px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(T("Várakozás az autók pozíciójára…"), W / 2, H / 2);
      return;
    }
    const pulse = 0.55 + 0.45 * Math.sin(now / 180);
    if (track) drawTrack(pulse);
    if (view.mode === "follow") drawTrails(list, now);
    drawCars(list);
  }

  function segments() {
    const n = track.n;
    const b1 = track.s1 != null ? Math.round(track.s1 / track.bin) : null;
    const b2 = track.s2 != null ? Math.round(track.s2 / track.bin) : null;
    return b1 != null && b2 != null ? [[0, b1], [b1, b2], [b2, n]] : [[0, n]];
  }

  function smoothPath(points) {
    ctx.beginPath();
    if (points.length < 2) return;
    ctx.moveTo(points[0][0], points[0][1]);
    for (let k = 1; k < points.length - 1; k++) {
      const mx = (points[k][0] + points[k + 1][0]) / 2, my = (points[k][1] + points[k + 1][1]) / 2;
      ctx.quadraticCurveTo(points[k][0], points[k][1], mx, my);
    }
    ctx.lineTo(points[points.length - 1][0], points[points.length - 1][1]);
  }

  function centerRun(from, to) {
    const n = track.n, out = [];
    let lx = null, ly = null;
    for (let i = from; i <= to; i++) {
      const p = track.pts[i % n];
      if (!p) continue;
      const [x, y] = scr(p);
      if (lx !== null && Math.hypot(x - lx, y - ly) < 1.2 && i !== to) continue;
      out.push([x, y]); lx = x; ly = y;
    }
    return out;
  }

  // ------------------------------------------------------------ talaj: fu, fold, kavics, razoko
  // A szerver 0,5 m-es vilag-racson kuldi, ahol mar jart kerek (fu / kavics csak ott, ahol valaki letert).
  // Tipusonkent egy Path2D vilagkoordinataban; rajzolaskor a vilag -> kepernyo affin transzformacioval.
  let surf = null;            // {paths: [null, fu, fold, kavics, razoko piros, razoko feher], n}
  const SURF_COL = [null, "rgba(64,132,58,.85)", "rgba(128,92,58,.85)", "rgba(200,176,126,.88)", "#d9363e", "#f2f2f2"];
  function setSurf(m) {
    const c = m.c || [], cs = m.cell || 0.5, h = cs * 0.62;          // kis atfedes, hogy ne legyen hezag
    const paths = SURF_COL.map(() => new Path2D());
    let n = 0;
    for (let i = 0; i + 2 < c.length; i += 3) {
      const t = c[i + 2];
      if (!paths[t]) continue;
      paths[t].rect(c[i] * cs - h, c[i + 1] * cs - h, 2 * h, 2 * h);
      n++;
    }
    const cnt = [0, 0, 0, 0, 0, 0];
    for (let i = 2; i < c.length; i += 3) cnt[c[i]]++;
    surf = { paths, n, cnt, feat: m.feat || null };
    const lbl = $("#m-surf");
    if (lbl) {
      const parts = [];
      if (cnt[4] + cnt[5]) parts.push(T("rázókő"));
      if (cnt[1]) parts.push(T("fű"));
      if (cnt[3]) parts.push(T("kavics"));
      if (cnt[2]) parts.push(T("föld"));
      lbl.textContent = parts.length ? T("Talaj: {x} (ahol már járt autó)", { x: parts.join(" · ") }) : T("Talaj: gyűjtés alatt");
    }
  }
  function drawSurf(types) {
    if (!surf || !surf.n || !geo) return;
    const p0 = scr([0, 0]), px = scr([1, 0]), pz = scr([0, 1]);
    ctx.save();
    ctx.transform(px[0] - p0[0], px[1] - p0[1], pz[0] - p0[0], pz[1] - p0[1], p0[0], p0[1]);
    for (const t of types) { ctx.fillStyle = SURF_COL[t]; ctx.fill(surf.paths[t]); }
    ctx.restore();
  }

  // tiszta palyaszel menti alakzatok (a szerver a talajcellakbol szamolja): kifuto foltok es razokovek
  const RUN_COL = [null, "rgba(58,118,52,.9)", "rgba(120,88,56,.9)", "rgba(196,172,122,.92)"];
  function sideRuns(arr) {               // [[kezdo, veg, ertek]]: egymast koveto azonos, nem 0 ertekek (korkorosen)
    const n = track.n, out = [];
    if (!arr || arr.length !== n) return out;
    let b = 0;
    while (b < n && arr[b]) b++;         // ures helyrol indulunk, hogy a celvonalon atnyulo darab egyben legyen
    if (b === n) return [[0, n - 1, arr[0]]];
    let i = 1;
    while (i <= n) {
      const v = arr[(b + i) % n];
      if (!v) { i++; continue; }
      let j = i;
      while (j < n && arr[(b + j + 1) % n] === v) j++;
      out.push([b + i, b + j, v]);
      i = j + 1;
    }
    return out;
  }
  function bandPoly(o, a, b, inner, outer) {   // a palyaszeltol (inner..outer m, kifele +) sav az a..b szakaszon
    const n = track.n, sg = o === 0 ? 1 : -1, A = [], B = [];
    for (let i = a; i <= b + 1; i++) {
      const k = i % n, e = track.edges[k][o];
      A.push(scr(edgePt(k, e + sg * inner(k)))); B.push(scr(edgePt(k, e + sg * outer(k))));
    }
    return [A, B];
  }
  function drawRunoff(f) {
    for (let o = 0; o < 2; o++) {
      for (const [a, b, t] of sideRuns(f.rt[o])) {
        const [A, B] = bandPoly(o, a, b, () => -0.2, (k) => f.re[o][k] || 1.5);
        ctx.beginPath();
        A.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
        for (let i = B.length - 1; i >= 0; i--) ctx.lineTo(B[i][0], B[i][1]);
        ctx.closePath(); ctx.fillStyle = RUN_COL[t]; ctx.fill();
      }
    }
  }
  function drawKerbs(f) {
    const px = geo.s;                             // kepernyo-pont / meter
    for (let o = 0; o < 2; o++) {
      const has = f.kerb[o].map((w) => (w > 0 ? 1 : 0));
      for (const [a, b] of sideRuns(has)) {
        const n = track.n, sg = o === 0 ? 1 : -1, mid = [];
        let wmax = 0;
        for (let i = a; i <= b + 1; i++) {
          const k = i % n, w = f.kerb[o][k] || f.kerb[o][(k + n - 1) % n] || 1.2;
          wmax = Math.max(wmax, w);
          mid.push(scr(edgePt(k, track.edges[k][o] + sg * (w - 0.3) / 2)));
        }
        const lw = Math.max(1.5, (wmax + 0.3) * px);
        ctx.lineCap = "butt";
        smoothPath(mid); ctx.strokeStyle = "#f2f2f2"; ctx.lineWidth = lw; ctx.setLineDash([]); ctx.stroke();
        smoothPath(mid); ctx.strokeStyle = "#d9363e"; ctx.setLineDash([Math.max(2, 1.2 * px), Math.max(2, 1.2 * px)]); ctx.stroke();
        ctx.setLineDash([]); ctx.lineCap = "round";
      }
    }
  }

  function drawTrack(pulse) {
    const n = track.n;
    const segs = segments();
    ctx.lineJoin = "round"; ctx.lineCap = "round";
    const wide = track.edges && track.full && geo.s * 14 >= 6;    // eleg nagy-e a sav (~14 m), hogy szelesen rajzoljuk
    const feat = surf && surf.feat;
    if (view.raw) drawSurf([1, 2, 3]);                            // nyers talajcellak (fu, fold, kavics)
    else if (wide && feat) drawRunoff(feat);                      // tiszta kifuto-foltok
    if (wide) {
      // aszfaltsav a tanult szelekkel
      // eloszor az aszfalt (minden szektor), aztan a razoko, vegul a szelek vonala
      const sides = segs.map(([a, b], si) => {
        const left = [], right = [];
        for (let i = a; i <= b; i++) {
          const k = i % n, [l, r] = track.edges[k];
          left.push(scr(edgePt(k, l))); right.push(scr(edgePt(k, r)));
        }
        const yellow = flags.fcy || (segs.length === 3 && flags.sy[si]);
        ctx.beginPath();
        left.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
        for (let i = right.length - 1; i >= 0; i--) ctx.lineTo(right[i][0], right[i][1]);
        ctx.closePath();
        ctx.fillStyle = yellow ? `rgba(255,216,77,${0.35 + 0.25 * pulse})` : (segs.length === 3 ? ASPHALT[si] : ASPHALT[0]);
        ctx.fill();
        return { left, right, yellow };
      });
      if (view.raw) drawSurf([4, 5]);                             // nyers razoko-cellak
      else if (feat) drawKerbs(feat);                             // tiszta razoko-csikok a palyaszel menten
      sides.forEach(({ left, right, yellow }) => {
        ctx.strokeStyle = yellow ? "#ffd84d" : "rgba(235,240,250,.85)";
        ctx.lineWidth = view.mode === "follow" ? 2 : 1.2;
        smoothPath(left); ctx.stroke();
        smoothPath(right); ctx.stroke();
      });
      if (view.mode === "follow") {                 // a referencia-iv (a sajat korbol tanult vonal) halvanyan
        ctx.setLineDash([6, 8]);
        smoothPath(centerRun(0, n)); ctx.strokeStyle = "rgba(255,255,255,.32)"; ctx.lineWidth = 1.5; ctx.stroke();
        ctx.setLineDash([]);
      }
    } else {
      smoothPath(centerRun(0, n));
      ctx.strokeStyle = "rgba(0,0,0,.55)"; ctx.lineWidth = 15; ctx.stroke();
      segs.forEach(([a, b], i) => {
        const yellow = flags.fcy || (segs.length === 3 && flags.sy[i]);
        smoothPath(centerRun(a, b));
        if (yellow) {
          ctx.strokeStyle = `rgba(255,216,77,${0.35 * pulse})`; ctx.lineWidth = 22; ctx.stroke();
          ctx.strokeStyle = "#ffd84d"; ctx.lineWidth = 8;
        } else {
          ctx.strokeStyle = segs.length === 3 ? SEC_BASE[i] : SEC_BASE[0]; ctx.lineWidth = 7;
        }
        ctx.stroke();
      });
      if (view.raw) drawSurf([4, 5]);
    }
    // celvonal + szektorhatarok + feliratok
    const tick = (bin, color, w) => {
      bin = ((bin % n) + n) % n;
      if (!track.pts[bin] || !track.pts[(bin + 2) % n]) return;
      const half = wide ? null : 13;
      let a, b;
      if (wide) { const [l, r] = track.edges[bin]; a = scr(edgePt(bin, l)); b = scr(edgePt(bin, r)); }
      else {
        const [x, y] = scr(track.pts[bin]), [x2, y2] = scr(track.pts[(bin + 2) % n]);
        let dx = x2 - x, dy = y2 - y; const l = Math.hypot(dx, dy) || 1; dx /= l; dy /= l;
        a = [x - dy * half, y + dx * half]; b = [x + dy * half, y - dx * half];
      }
      ctx.beginPath(); ctx.moveTo(...a); ctx.lineTo(...b);
      ctx.strokeStyle = color; ctx.lineWidth = w; ctx.lineCap = "butt"; ctx.stroke(); ctx.lineCap = "round";
    };
    tick(0, "#ffffff", 4); tick(0, "rgba(0,0,0,.8)", 1.5);
    if (segs.length === 3) {
      tick(segs[1][0], "rgba(255,255,255,.85)", 2.5);
      tick(segs[2][0], "rgba(255,255,255,.85)", 2.5);
      ctx.font = "800 12px system-ui, sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
      segs.forEach(([a, b], i) => {
        const mid = Math.round((a + b) / 2) % n;
        if (!track.pts[mid] || !track.pts[(mid + 2) % n]) return;
        const out = wide ? track.edges[mid][0] + 12 / geo.s : 0;
        const [x, y] = scr(wide ? edgePt(mid, out) : track.pts[mid]);
        let lx = x, ly = y;
        if (!wide) {
          const [x2, y2] = scr(track.pts[(mid + 2) % n]);
          let dx = x2 - x, dy = y2 - y; const l = Math.hypot(dx, dy) || 1; dx /= l; dy /= l;
          lx = x - dy * 26; ly = y + dx * 26;
        }
        if (lx < -20 || ly < -20 || lx > W + 20 || ly > H + 20) return;
        const yellow = flags.fcy || flags.sy[i];
        ctx.fillStyle = yellow ? "#ffd84d" : "rgba(10,12,18,.8)";
        ctx.beginPath(); ctx.roundRect(lx - 14, ly - 9, 28, 18, 6); ctx.fill();
        ctx.fillStyle = yellow ? "#1d1700" : "#c9d2e3";
        ctx.fillText("S" + (i + 1), lx, ly + 0.5);
      });
    }
  }

  function wrapDiff(a, b, L) { let d = a - b; if (L > 0) { d = ((d % L) + L * 1.5) % L - L / 2; } return d; }

  // autok kijelzett helye: kor menti simitott mozgas + simitott oldaleltolas
  // Ido-alapu mozgatas (kepkocka-szamtol fuggetlen): a kijelzett hely a sebesseggel elore halad, es
  // ~0,25 mp-es idoallandoval igazodik a mert helyhez - igy az uj adat erkezesekor nincs ugras.
  // A sajat auto helye a gyors telemetriabol jon (10-30 Hz, meterre pontos kor menti tavolsag).
  let lastUpd = 0, own = null;
  function updateCars(now) {
    const L = track ? track.L : 0;
    const dt = lastUpd ? Math.min(0.1, (now - lastUpd) / 1000) : 0;
    lastUpd = now;
    const k = 1 - Math.exp(-dt / 0.25);
    const list = [];
    cars.forEach((c) => {
      if (view.only === "cls" && !(c.fl & 4) && !(c.fl & 1)) return;
      let p = null;
      if (track && track.full && !(c.fl & 2)) {
        const fresh = (c.fl & 1) && own && now - own.t < 1000;
        const ld0 = fresh ? own.s : c.ld, v = fresh ? own.v : c.spd, t0 = fresh ? own.t : c.t;
        const target = ld0 + v * Math.min(0.6, (now - t0) / 1000);
        if (c.dispLd == null || Math.abs(wrapDiff(target, c.dispLd, L)) > 150) c.dispLd = target;
        else {
          c.dispLd += v * dt;
          c.dispLd += wrapDiff(target, c.dispLd, L) * k;
        }
        if (L > 0) c.dispLd = ((c.dispLd % L) + L) % L;
        const offT = fresh && own.off != null ? own.off : c.offT;
        c.off = c.off == null ? offT : c.off + (offT - c.off) * k;
        const base = posAt(c.dispLd), b = binAt(c.dispLd);
        if (base) p = [base[0] + track.nx[b] * c.off, base[1] + track.nz[b] * c.off];
      }
      if (!p) {
        c.dispX = c.dispX == null ? c.x : c.dispX + (c.x - c.dispX) * 0.25;
        c.dispZ = c.dispZ == null ? c.z : c.dispZ + (c.z - c.dispZ) * 0.25;
        p = [c.dispX, c.dispZ];
      }
      c.disp = p;
      list.push(c);
    });
    if (now - lastTrail > 100) {           // nyomvonal: 10 pont / mp, 5 mp-ig
      lastTrail = now;
      for (const c of list) {
        (c.trail = c.trail || []).push([c.disp[0], c.disp[1], now]);
        while (c.trail.length && now - c.trail[0][2] > TRAIL_MS) c.trail.shift();
      }
    }
    return list;
  }

  function drawTrails(list, now) {
    ctx.lineCap = "round"; ctx.lineJoin = "round";
    for (const c of list) {
      if (!c.trail || c.trail.length < 3 || (c.fl & 2)) continue;
      const pts = c.trail.map((t) => scr(t));
      const seg = c.trail.slice(1).map((t, i) => Math.hypot(t[0] - c.trail[i][0], t[1] - c.trail[i][1]));
      const lim = Math.max(25, 3 * (seg.slice().sort((x, y) => x - y)[seg.length >> 1] || 0));
      const col = c.fl & 1 ? "255,77,79" : hexRgb(CLS_COLOR[c.cls] || "#888888");
      for (let i = 1; i < pts.length; i++) {
        const a = 1 - (now - c.trail[i][2]) / TRAIL_MS;
        // ugras (box, visszaallitas): a szokasos lepes 3-szorosanal (min. 25 m) nagyobb -> nem kotjuk ossze
        if (seg[i - 1] > lim) continue;
        ctx.strokeStyle = `rgba(${col},${(a * 0.85).toFixed(2)})`;
        ctx.lineWidth = (c.fl & 1 ? 3.5 : 2.5) * (0.4 + 0.6 * a);
        ctx.beginPath(); ctx.moveTo(...pts[i - 1]); ctx.lineTo(...pts[i]); ctx.stroke();
      }
    }
  }
  function hexRgb(h) { const v = parseInt(h.slice(1), 16); return `${v >> 16},${(v >> 8) & 255},${v & 255}`; }

  function drawCars(list) {
    list.sort((a, b) => (a.fl & 1) - (b.fl & 1) || b.place - a.place);
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    const follow = view.mode === "follow";
    for (const c of list) {
      const [x, y] = scr(c.disp);
      if (x < -30 || y < -30 || x > W + 30 || y > H + 30) continue;
      const me = c.fl & 1, pit = c.fl & 2;
      const r = me ? 12 : (follow ? 10.5 : 9.5);
      ctx.globalAlpha = pit ? 0.35 : 1;
      if (me) { ctx.beginPath(); ctx.arc(x, y, r + 6, 0, Math.PI * 2); ctx.fillStyle = "rgba(255,77,79,.35)"; ctx.fill(); }
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fillStyle = me ? "#ff4d4f" : (CLS_COLOR[c.cls] || "#777");
      ctx.fill();
      ctx.lineWidth = me ? 2.5 : 1.5;
      ctx.strokeStyle = me ? "#ffffff" : "rgba(0,0,0,.7)";
      ctx.stroke();
      const txt = view.label === "pos" ? String(c.place) : (c.num || String(c.place));
      ctx.fillStyle = "#fff";
      ctx.font = `800 ${txt.length > 2 ? 9 : 11}px system-ui, sans-serif`;
      ctx.fillText(txt, x, y + 0.5);
      ctx.globalAlpha = 1;
    }
  }

  // ------------------------------------------------------------ oldalsav
  function updateSide(m) {
    const f = m.flags || {};
    flags = { sy: f.sectorYellow || [false, false, false], fcy: !!f.fcy, raw: f.sectorRaw || [] };
    $$("#m-sectors .msec").forEach((d, i) => {
      const y = flags.fcy || flags.sy[i];
      d.classList.toggle("yellow", y);
      $("b", d).textContent = flags.fcy ? "FCY" : T(y ? "SÁRGA" : "ZÖLD");
    });
    $("#m-raw").textContent = flags.raw.length ? T("nyers jelzés: ") + flags.raw.join(" · ") : "";
    const counts = {};
    for (const c of m.cars || []) counts[c[6]] = (counts[c[6]] || 0) + 1;
    const key = JSON.stringify(counts);
    const box = $("#m-legend");
    if (box.dataset.key !== key) {
      box.dataset.key = key;
      box.replaceChildren(...Object.entries(counts).map(([cls, n]) => {
        const d = el("span", "mleg");
        const dot = el("i"); dot.style.background = CLS_COLOR[cls] || "#777";
        d.append(dot, el("span", "", `${cls} · ${n}`));
        return d;
      }));
    }
  }

  App.register({
    init() {
      $("#m-label").addEventListener("change", (e) => { view.label = e.target.value; saveView(); });
      $("#m-only").addEventListener("change", (e) => { view.only = e.target.value; saveView(); });
      $("#m-rot").addEventListener("click", () => { view.rot = (view.rot + 1) % 4; saveView(); });
      $("#m-flip").addEventListener("click", () => { view.flip = !view.flip; saveView(); });
      $("#m-mode").addEventListener("click", () => { view.mode = view.mode === "follow" ? "full" : "follow"; saveView(); });
      $("#m-head").addEventListener("click", () => { view.headUp = !view.headUp; saveView(); });
      $("#m-raw").addEventListener("click", () => { view.raw = !view.raw; saveView(); });
      $("#m-zin").addEventListener("click", () => { view.zoom = Math.min(12, view.zoom * 1.35); saveView(); });
      $("#m-zout").addEventListener("click", () => { view.zoom = Math.max(0.8, view.zoom / 1.35); saveView(); });
      syncControls();
      const rb = $("#m-relearn");
      if (App.VIEW || App.DEMO) rb.remove();
      else {
        let armed = 0;
        rb.addEventListener("click", async () => {
          if (Date.now() - armed > 3000) {
            armed = Date.now(); rb.textContent = T("Biztos? Koppints újra"); rb.classList.add("on");
            setTimeout(() => { rb.textContent = T("↺ Pálya újratanulása"); rb.classList.remove("on"); }, 3000);
            return;
          }
          armed = 0; rb.textContent = T("↺ Pálya újratanulása"); rb.classList.remove("on");
          try { await fetch("/api/map-reset", { method: "POST" }); App.toast(T("A pálya újratanulása elindult")); }
          catch (e) { App.toast(T("Nincs kapcsolat a PC-vel")); }
        });
      }
      new ResizeObserver(() => { if (visible) resize(); }).observe($("#map"));
    },
    onShow(tab) { visible = tab === "map"; if (visible) resize(); },
    onTrack(m) { setTrack(m); },
    onSurf(m) { setSurf(m); },
    onSlow(m) {
      const now = performance.now();
      const seen = new Set();
      for (const [id, ld, spd, x, z, place, cls, num, fl] of m.cars || []) {
        seen.add(id);
        const c = cars.get(id) || {};
        Object.assign(c, { ld, spd, x, z, place, cls, num, fl, t: now });
        c.offT = lateral(c);
        cars.set(id, c);
      }
      for (const id of cars.keys()) if (!seen.has(id)) cars.delete(id);
      App.mapCars = cars;                  // a 3D nezet a sajat autot innen veszi
      if (!track) geo = null;
      updateSide(m);
    },
    onLive(on) { if (!on) { cars.clear(); own = null; } },
    onFast(m) {
      // pontos kor menti tavolsag; regi felvetelben a 4 m-es szakasz pontja (az is 10 Hz, jobb a 2 Hz-esnel)
      const sv = m.s != null ? m.s : m.bin != null && track ? m.bin * track.bin : null;
      own = sv != null ? { s: sv, v: (m.spd || 0) / 3.6, off: m.off, t: performance.now() } : null;
    },
    onRec(m) { if (m.name) { own = null; cars.forEach((c) => { c.dispLd = null; }); } },
    frame(now) { if (visible) draw(now); },
  });
})();
