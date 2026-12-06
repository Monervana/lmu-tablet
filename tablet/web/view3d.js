"use strict";
// 3D ful: a palya terben (valos magassaggal, aszfaltsavval), folotte a sebesseg-fal:
// a mostani kor eloben epul, a legjobb (vagy elozo) kor vekony vonalkent latszik mellette.

(() => {
  let ctx = null, W = 0, H = 0, DPR = 1, visible = false, dirty = true;
  let cam = { yaw: 0.6, pitch: 0.62, zoom: 1, auto: false };
  let opt = { color: "speed", ref: "best", ex: 1, wh: 1 };
  let model = null;                 // a palyabol eloallitott, lepteto altal ritkitott geometria
  let modelFor = null;
  let speed = { cur: [], last: null, best: null, lastTime: null, bestTime: null };
  // A szerver a "speed" uzenetet csak 0,5 mp-enkent (felvetelben 5 mp-enkent) kuldi, a pont viszont
  // 10-30 Hz-en mozog: a mostani kor falat a sajat auto adataibol (tel: bin + sebesseg) azonnal epitjuk.
  let curBin = null, curSpd = null, wrapped = false;
  function growCur(bin, spd) {
    const cur = speed.cur;
    if (!cur || !cur.length || bin < 0 || bin >= cur.length) return;
    const n = cur.length, v = Math.round(spd);
    if (curBin != null) {
      const d = bin - curBin;
      if (d < -n / 2) {                                   // uj kor: elolrol
        speed.cur = new Array(n).fill(null);
        wrapped = true;
      } else if (d < -3) {                                // visszaugras (tekeres a felvetelben)
        for (let i = bin + 1; i <= curBin; i++) cur[i] = null;
      } else if (d > 1 && d <= 12) {                      // kimaradt bin-ek: atmenet a ket minta kozott
        for (let i = 1; i < d; i++) cur[curBin + i] = Math.round(curSpd + (v - curSpd) * i / d);
      }
    }
    speed.cur[bin] = v;
    curBin = bin; curSpd = v;
  }
  function mergeSpeed(m) {
    const old = speed.cur, n = old ? old.length : 0;
    if (curBin != null && old && m.cur && m.cur.length === n && n) {
      let sMax = -1;
      for (let i = n - 1; i >= 0; i--) if (m.cur[i] != null) { sMax = i; break; }
      if (wrapped && sMax > curBin + n / 2) m.cur = old;  // mi mar uj korben vagyunk, a szerver meg az elozot kuldte
      else {                                              // a szerver adata + amit azota mi epitettunk
        wrapped = false;
        for (let i = 0; i <= curBin; i++) if (m.cur[i] == null && old[i] != null) m.cur[i] = old[i];
      }
    }
    speed = m;
  }
  let lastT = 0, lastDraw = 0;
  let tel = { spd: null, bin: null, t: 0 };   // sajat sebesseg (km/h) es szakasz a gyors telemetriabol

  // ------------------------------------------------------------ beallitasok
  function loadOpt() {
    try { Object.assign(opt, JSON.parse(localStorage.getItem("v3d:opt") || "{}")); } catch (e) { /* - */ }
    try { Object.assign(cam, JSON.parse(localStorage.getItem("v3d:cam") || "{}")); } catch (e) { /* - */ }
    $("#v3-color").value = opt.color; $("#v3-ref").value = opt.ref;
    $("#v3-ex").value = String(opt.ex); $("#v3-wh").value = String(opt.wh);
    $("#v3-auto").classList.toggle("on", cam.auto);
  }
  function saveOpt() {
    try {
      localStorage.setItem("v3d:opt", JSON.stringify(opt));
      localStorage.setItem("v3d:cam", JSON.stringify(cam));
    } catch (e) { /* - */ }
    dirty = true;
  }

  // ------------------------------------------------------------ geometria
  function buildModel() {
    const t = App.trackData;
    if (!t || !t.full) { model = null; return; }
    const n = t.n, step = Math.max(1, Math.round(n / 420));
    const idx = [];
    for (let i = 0; i < n; i += step) idx.push(i);
    let cx = 0, cz = 0;
    for (const p of t.pts) { cx += p[0]; cz += p[1]; }
    cx /= n; cz /= n;
    let R = 1;
    for (const p of t.pts) R = Math.max(R, Math.hypot(p[0] - cx, p[1] - cz));
    let eMin = Infinity;
    const elev = t.elev && t.elev.length === n ? t.elev : null;
    if (elev) for (const e of elev) if (e != null) eMin = Math.min(eMin, e);
    model = { t, n, step, idx, cx, cz, R, elev, eMin: isFinite(eMin) ? eMin : 0 };
    modelFor = t;
  }

  const yAt = (i) => (model.elev && model.elev[i] != null ? (model.elev[i] - model.eMin) * opt.ex : 0);
  function edgeW(i) {
    const t = model.t, k = i % model.n;
    const [l, r] = t.edges ? t.edges[k] : [6, -6];
    return [[t.pts[k][0] + t.nx[k] * l, t.pts[k][1] + t.nz[k] * l], [t.pts[k][0] + t.nx[k] * r, t.pts[k][1] + t.nz[k] * r]];
  }

  // kamera: yaw a fuggoleges tengely korul, pitch 0 = oldalnezet, 90 fok = felulnezet (mint a 2D terkep)
  let C = null;
  function setupCam() {
    const cy = Math.cos(cam.yaw), sy = Math.sin(cam.yaw), cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch);
    C = { cy, sy, cp, sp, dist: model.R * 2.5 / cam.zoom, f: Math.min(W, H) * 1.05, yMid: wallScale() * 120 * 0.4 };
  }
  // vilag (x, y, z) -> [kepernyo x, kepernyo y, melyseg]
  function proj(x, y, z) {
    const dx = x - model.cx, dz = z - model.cz, dy = y - C.yMid;
    const X = dx * C.cy - dz * C.sy, Zf = dx * C.sy + dz * C.cy;
    const depth = -dy * C.sp + Zf * C.cp + C.dist;
    const up = dy * C.cp + Zf * C.sp;
    if (depth < 1) return null;
    return [W / 2 + C.f * X / depth, H * 0.54 - C.f * up / depth, depth];
  }
  const wallScale = () => (model ? model.R * 0.0011 * opt.wh : 1);      // m / (km/h)

  // ------------------------------------------------------------ szinek
  function speedRange() {
    const vals = [];
    for (const a of [speed.best, speed.last, speed.cur]) if (a) for (const v of a) if (v != null) vals.push(v);
    if (vals.length < 20) return [60, 300];
    vals.sort((a, b) => a - b);
    return [vals[Math.floor(vals.length * 0.02)], vals[Math.floor(vals.length * 0.98)]];
  }
  function speedColor(v, lo, hi, a) {
    const f = Math.max(0, Math.min(1, (v - lo) / Math.max(1, hi - lo)));
    return `hsla(${Math.round(240 - 240 * f)},85%,${52 + 6 * Math.sin(f * Math.PI)}%,${a})`;
  }
  function deltaColor(d, a) {
    const f = Math.max(-1, Math.min(1, d / 12));            // +-12 km/h a teljes skala
    if (Math.abs(f) < 0.17) return `rgba(200,206,220,${a})`;
    return f > 0 ? `rgba(54,208,122,${a * (0.45 + 0.55 * f)})` : `rgba(255,77,79,${a * (0.45 - 0.55 * f)})`;
  }
  const refArr = () => (opt.ref === "best" ? speed.best : opt.ref === "last" ? speed.last : null);

  // ------------------------------------------------------------ rajzolas
  function resize() {
    const c = $("#v3d"), r = c.getBoundingClientRect();
    DPR = Math.min(2, window.devicePixelRatio || 1);
    W = r.width; H = r.height;
    c.width = Math.round(W * DPR); c.height = Math.round(H * DPR);
    ctx = c.getContext("2d");
    dirty = true;
  }

  function draw() {
    if (!ctx) resize();
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.clearRect(0, 0, W, H);
    if (App.trackData !== modelFor) buildModel();
    if (!model) {
      ctx.fillStyle = "rgba(154,163,178,.8)"; ctx.font = "600 15px system-ui, sans-serif"; ctx.textAlign = "center";
      ctx.fillText(T("A 3D nézethez előbb a pályát kell feltérképezni (Térkép fül)…"), W / 2, H / 2);
      return;
    }
    setupCam();
    const { idx, n, t } = model;
    const ks = wallScale();
    const [lo, hi] = speedRange();
    const ref = refArr();
    const cur = speed.cur || [];
    const items = [];                                    // [melyseg, rajzolo fuggveny]

    // palyasav + szel
    const ground = idx.map((i) => {
      const [l, r] = edgeW(i), y = yAt(i);
      return [proj(l[0], y, l[1]), proj(r[0], y, r[1])];
    });
    const b1 = t.s1 != null ? t.s1 / t.bin : -1, b2 = t.s2 != null ? t.s2 / t.bin : -1;
    for (let k = 0; k < idx.length; k++) {
      const a = ground[k], b = ground[(k + 1) % idx.length];
      if (!a[0] || !a[1] || !b[0] || !b[1]) continue;
      const i = idx[k];
      const sec = b1 < 0 ? 0 : i < b1 ? 0 : i < b2 ? 1 : 2;
      const depth = (a[0][2] + a[1][2] + b[0][2] + b[1][2]) / 4 + 0.5;      // a fal ele keruljon azonos helyen
      items.push([depth, () => {
        ctx.beginPath(); ctx.moveTo(a[0][0], a[0][1]); ctx.lineTo(b[0][0], b[0][1]); ctx.lineTo(b[1][0], b[1][1]); ctx.lineTo(a[1][0], a[1][1]); ctx.closePath();
        ctx.fillStyle = ["#4a5163", "#444b5c", "#3e4555"][sec]; ctx.fill();
        ctx.strokeStyle = "rgba(235,240,250,.75)"; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(a[0][0], a[0][1]); ctx.lineTo(b[0][0], b[0][1]); ctx.moveTo(a[1][0], a[1][1]); ctx.lineTo(b[1][0], b[1][1]); ctx.stroke();
      }]);
    }

    // sebesseg-fal (mostani kor) a kozepvonalon
    const vAt = (arr, i) => {               // a ritkitott pont korul atlag
      if (!arr || !arr.length) return null;
      let s = 0, c = 0;
      for (let j = 0; j < model.step; j++) { const v = arr[(i + j) % n]; if (v != null) { s += v; c++; } }
      return c ? s / c : null;
    };
    const wall = idx.map((i) => {
      const v = vAt(cur, i), p = t.pts[i], y = yAt(i);
      return v == null ? null : { v, i, base: proj(p[0], y, p[1]), top: proj(p[0], y + v * ks, p[1]) };
    });
    for (let k = 0; k < idx.length; k++) {
      const a = wall[k], b = wall[(k + 1) % idx.length];
      if (!a || !b || !a.base || !a.top || !b.base || !b.top) continue;
      const v = (a.v + b.v) / 2;
      let fill;
      if (opt.color === "delta" && ref) {
        const r = vAt(ref, a.i);
        fill = r == null ? speedColor(v, lo, hi, 0.8) : deltaColor(v - r, 0.85);
      } else fill = speedColor(v, lo, hi, 0.78);
      const depth = (a.base[2] + a.top[2] + b.base[2] + b.top[2]) / 4;
      items.push([depth, () => {
        ctx.beginPath(); ctx.moveTo(a.base[0], a.base[1]); ctx.lineTo(b.base[0], b.base[1]); ctx.lineTo(b.top[0], b.top[1]); ctx.lineTo(a.top[0], a.top[1]); ctx.closePath();
        ctx.fillStyle = fill; ctx.fill();
        ctx.beginPath(); ctx.moveTo(a.top[0], a.top[1]); ctx.lineTo(b.top[0], b.top[1]);
        ctx.strokeStyle = "rgba(255,255,255,.9)"; ctx.lineWidth = 1.6; ctx.stroke();
      }]);
    }

    // referencia (legjobb / elozo kor) vonala
    if (ref && ref.length) {
      const pts = idx.map((i) => { const v = vAt(ref, i), p = t.pts[i]; return v == null ? null : proj(p[0], yAt(i) + v * ks, p[1]); });
      for (let k = 0; k < idx.length; k++) {
        const a = pts[k], b = pts[(k + 1) % idx.length];
        if (!a || !b) continue;
        items.push([(a[2] + b[2]) / 2 - 0.5, () => {
          ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]);
          ctx.strokeStyle = opt.ref === "best" ? "rgba(190,120,255,.95)" : "rgba(255,255,255,.85)"; ctx.lineWidth = 2; ctx.stroke();
        }]);
      }
    }

    // sajat auto
    const me = meCar();
    if (me && me.ld != null) {  // eslint-disable-line
      const i = ((Math.round(myLd(me) / t.bin) % n) + n) % n, p = t.pts[i], y = yAt(i);
      const v = mySpeed(me);
      const g = proj(p[0], y, p[1]), top = proj(p[0], y + v * ks, p[1]);
      if (g && top) {
        items.push([g[2] - 1, () => {
          ctx.beginPath(); ctx.moveTo(g[0], g[1]); ctx.lineTo(top[0], top[1]);
          ctx.strokeStyle = "rgba(255,77,79,.9)"; ctx.lineWidth = 2; ctx.stroke();
          ctx.beginPath(); ctx.arc(top[0], top[1], 7, 0, Math.PI * 2); ctx.fillStyle = "#ff4d4f"; ctx.fill();
          ctx.lineWidth = 2; ctx.strokeStyle = "#fff"; ctx.stroke();
          ctx.beginPath(); ctx.arc(g[0], g[1], 4, 0, Math.PI * 2); ctx.fillStyle = "#ff4d4f"; ctx.fill();
        }]);
      }
    }

    // celvonal
    {
      const [l, r] = edgeW(0), y = yAt(0), a = proj(l[0], y, l[1]), b = proj(r[0], y, r[1]);
      if (a && b) items.push([(a[2] + b[2]) / 2 - 0.2, () => {
        ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.strokeStyle = "#fff"; ctx.lineWidth = 3; ctx.stroke();
      }]);
    }

    items.sort((a, b) => b[0] - a[0]);
    ctx.lineJoin = "round"; ctx.lineCap = "round";
    for (const it of items) it[1]();
    updateStats(me, lo, hi);
  }

  const mySpeed = (me) => (tel.spd != null && performance.now() - tel.t < 1500 ? tel.spd : me.spd * 3.6);

  // a sajat auto korpozicioja a lassu uzenet ota eltelt idovel elorevetitve (kulonben fekezesnel elcsuszna)
  const myLd = (me) => {
    if (tel.bin != null && performance.now() - tel.t < 1500 && model) return tel.bin * model.t.bin;
    return me.ld + me.spd * Math.min(1, (performance.now() - me.t) / 1000);
  };

  function meCar() {
    if (!App.mapCars) return null;
    for (const c of App.mapCars.values()) if (c.fl & 1) return c;
    return null;
  }

  const fmtT = (s) => (s == null ? "–" : `${Math.floor(s / 60)}:${(s % 60).toFixed(3).padStart(6, "0")}`);
  function updateStats(me, lo, hi) {
    const delta = opt.color === "delta" && refArr();
    $(".v3-legend").classList.toggle("delta", !!delta);
    $("#v3-vmax").textContent = delta ? T("gyorsabb") : `${Math.round(hi)} km/h`;
    $("#v3-vmin").textContent = delta ? T("lassabb") : Math.round(lo);
    $("#v3-now").textContent = me ? `${Math.round(mySpeed(me))} km/h` : "–";
    $("#v3-best").textContent = fmtT(speed.bestTime);
    const ref = refArr(), d = $("#v3-delta");
    if (me && ref && ref.length && model) {
      const i = ((Math.round(myLd(me) / model.t.bin) % model.n) + model.n) % model.n;
      const r = ref[i];
      if (r != null) {
        const dv = Math.round(mySpeed(me) - r);
        d.textContent = (dv > 0 ? "+" : "") + dv + " km/h";
        d.style.color = dv > 2 ? "#7ff0ae" : dv < -2 ? "#ff8a8c" : "";
        return;
      }
    }
    d.textContent = "–"; d.style.color = "";
  }

  // ------------------------------------------------------------ erintes / eger
  function bindInput() {
    const c = $("#v3d");
    const ptrs = new Map();
    let pinch0 = 0, zoom0 = 1;
    c.style.touchAction = "none";
    c.addEventListener("pointerdown", (e) => {
      c.setPointerCapture(e.pointerId); ptrs.set(e.pointerId, [e.clientX, e.clientY]);
      if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; pinch0 = Math.hypot(a[0] - b[0], a[1] - b[1]); zoom0 = cam.zoom; }
    });
    c.addEventListener("pointermove", (e) => {
      if (!ptrs.has(e.pointerId)) return;
      const [px, py] = ptrs.get(e.pointerId);
      ptrs.set(e.pointerId, [e.clientX, e.clientY]);
      if (ptrs.size === 1) {
        cam.yaw += (e.clientX - px) * 0.008;
        cam.pitch = Math.max(0.12, Math.min(1.55, cam.pitch + (e.clientY - py) * 0.006));
      } else if (ptrs.size === 2 && pinch0 > 0) {
        const [a, b] = [...ptrs.values()];
        cam.zoom = Math.max(0.5, Math.min(8, zoom0 * Math.hypot(a[0] - b[0], a[1] - b[1]) / pinch0));
      }
      dirty = true;
    });
    const up = (e) => { ptrs.delete(e.pointerId); if (ptrs.size < 2) pinch0 = 0; if (!ptrs.size) saveOpt(); };
    c.addEventListener("pointerup", up); c.addEventListener("pointercancel", up);
    c.addEventListener("wheel", (e) => {
      e.preventDefault();
      cam.zoom = Math.max(0.5, Math.min(8, cam.zoom * (e.deltaY < 0 ? 1.12 : 1 / 1.12)));
      saveOpt();
    }, { passive: false });
  }

  App.register({
    init() {
      loadOpt();
      $("#v3-color").addEventListener("change", (e) => { opt.color = e.target.value; saveOpt(); });
      $("#v3-ref").addEventListener("change", (e) => { opt.ref = e.target.value; saveOpt(); });
      $("#v3-ex").addEventListener("change", (e) => { opt.ex = +e.target.value; saveOpt(); });
      $("#v3-wh").addEventListener("change", (e) => { opt.wh = +e.target.value; saveOpt(); });
      $("#v3-auto").addEventListener("click", () => { cam.auto = !cam.auto; $("#v3-auto").classList.toggle("on", cam.auto); saveOpt(); });
      $("#v3-reset").addEventListener("click", () => { Object.assign(cam, { yaw: 0.6, pitch: 0.62, zoom: 1 }); saveOpt(); });
      bindInput();
      new ResizeObserver(() => { if (visible) resize(); }).observe($("#v3d"));
    },
    onShow(tab) { visible = tab === "v3d"; if (visible) { resize(); dirty = true; } },
    onTrack() { dirty = true; },
    onSpeed(m) { mergeSpeed(m); dirty = true; },
    onRec(m) { if (m.name) { curBin = null; wrapped = false; } },              // uj lejatszas / tekeres: a szerver adata az irany
    onSlow() { dirty = true; },
    onFast(m) {
      if (m.spd != null) { tel = { spd: m.spd, bin: m.bin, t: performance.now() }; dirty = true; }
      if (m.spd != null && m.bin != null) growCur(m.bin, m.spd);
    },
    frame(now) {
      if (!visible) return;
      const dt = Math.min(0.1, (now - (lastT || now)) / 1000);
      lastT = now;
      if (cam.auto) { cam.yaw += dt * 0.18; dirty = true; }
      if (dirty && (cam.auto || now - lastDraw > 33)) { dirty = false; lastDraw = now; draw(); }
    },
  });
})();
