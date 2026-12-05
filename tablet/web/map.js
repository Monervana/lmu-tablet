"use strict";
// Terkep ful: a palya (a mezony mozgasabol tanulva), szektorzaszlok, autok pozicioja.

(() => {
  const CLS_COLOR = { HY: "#e5484d", P2: "#3e7bfa", P3: "#8e4ec6", GTE: "#30a46c", GT3: "#30a46c" };
  const SEC_BASE = ["#c9d2e3", "#aab6cc", "#8f9bb3"];   // S1, S2, S3 alapszin (halvany kulonbseg)

  let track = null;          // {pts (suru), L, bin, s1, s2, done, coverage, key}
  let cars = new Map();      // id -> {ld, spd, t, x, z, place, cls, num, fl, dispLd, dispX, dispZ}
  let flags = { sy: [false, false, false], fcy: false, raw: [] };
  let visible = false;
  let view = { rot: 0, flip: false, label: "num", only: "all" };
  let geo = null;            // kepernyo-transzformacio (atmeretezeskor / beallitaskor ujraszamolva)
  const cv = () => $("#map");
  let ctx = null, W = 0, H = 0, DPR = 1;

  // ------------------------------------------------------------ beallitasok palyankent
  const optKey = () => "map:" + (track ? track.key : "");
  function loadView() {
    try { Object.assign(view, JSON.parse(localStorage.getItem(optKey()) || "{}")); } catch (e) { /* - */ }
    syncControls();
  }
  function saveView() { try { localStorage.setItem(optKey(), JSON.stringify(view)); } catch (e) { /* - */ } geo = null; }
  function syncControls() {
    $("#m-label").value = view.label;
    $("#m-only").value = view.only;
    $("#m-flip").classList.toggle("on", view.flip);
  }

  // ------------------------------------------------------------ palya-adat
  function setTrack(m) {
    const n = m.pts.length;
    if (!n) { track = null; return; }
    const raw = m.pts;
    const pts = new Array(n);
    const filled = [];
    raw.forEach((p, i) => { if (p) filled.push(i); });
    // hianyzo szakaszok kitoltese a szomszedok kozti egyenessel (korkorosen)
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
    const key = `${m.track}|${Math.round(m.length)}`;
    const changedKey = !track || track.key !== key;
    track = { pts, n, L: m.length, bin: m.bin, s1: m.s1, s2: m.s2, done: m.done, coverage: m.coverage, key };
    geo = null;
    if (changedKey) loadView();
    const src = m.source === "own" ? `Pálya: saját tiszta körödből ✓ (${m.ownLaps} kör)`
      : m.source === "field" ? "Pálya: a mezőnyből – egy tiszta saját kör pontosítja"
        : `Feltérképezés a mezőnyből: ${Math.round(m.coverage * 100)}%`;
    $("#m-learn").textContent = src;
    $("#m-learn").className = "lbl" + (m.source === "own" ? " ok" : "");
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

  // ------------------------------------------------------------ kepernyo
  function resize() {
    const c = cv();
    const r = c.getBoundingClientRect();
    DPR = Math.min(3, window.devicePixelRatio || 1);
    W = r.width; H = r.height;
    c.width = Math.round(W * DPR); c.height = Math.round(H * DPR);
    ctx = c.getContext("2d");
    geo = null;
  }

  function rotPt(x, z) {
    // alap: x jobbra, z felfele; utana forgatas 90 fokonkent + tukrozes
    let u = x, v = -z;
    for (let k = 0; k < view.rot; k++) [u, v] = [-v, u];
    if (view.flip) u = -u;
    return [u, v];
  }

  function makeGeo() {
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
    const ox = (W - (x1 - x0) * s) / 2 - x0 * s, oy = (H - (y1 - y0) * s) / 2 - y0 * s;
    return { s, ox, oy };
  }
  function scr(p) {
    const [u, v] = rotPt(p[0], p[1]);
    return [geo.ox + u * geo.s, geo.oy + v * geo.s];
  }

  function sectorOf(ld) {
    if (!track || track.s1 == null || track.s2 == null) return null;
    return ld < track.s1 ? 0 : ld < track.s2 ? 1 : 2;
  }

  // ------------------------------------------------------------ rajzolas
  function draw(now) {
    if (!ctx) resize();
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.clearRect(0, 0, W, H);
    if (!geo) geo = makeGeo();
    if (!geo) {
      ctx.fillStyle = "rgba(154,163,178,.8)";
      ctx.font = "600 15px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("Várakozás az autók pozíciójára…", W / 2, H / 2);
      return;
    }
    const pulse = 0.55 + 0.45 * Math.sin(now / 180);
    if (track) drawTrack(pulse);
    drawCars(now);
  }

  function drawTrack(pulse) {
    const n = track.n;
    ctx.lineJoin = "round"; ctx.lineCap = "round";
    // alap (sotet szegely)
    const path = (from, to) => {
      ctx.beginPath();
      let run = [];
      const flush = () => {           // sima gorbe a pontokon at (felezopontos masodfoku ivek)
        if (run.length > 2) {
          ctx.moveTo(run[0][0], run[0][1]);
          for (let k = 1; k < run.length - 1; k++) {
            const mx = (run[k][0] + run[k + 1][0]) / 2, my = (run[k][1] + run[k + 1][1]) / 2;
            ctx.quadraticCurveTo(run[k][0], run[k][1], mx, my);
          }
          ctx.lineTo(run[run.length - 1][0], run[run.length - 1][1]);
        } else if (run.length === 2) { ctx.moveTo(...run[0]); ctx.lineTo(...run[1]); }
        run = [];
      };
      let lx = null, ly = null;
      for (let i = from; i <= to; i++) {
        const p = track.pts[i % n];
        if (!p) { flush(); lx = null; continue; }
        const [x, y] = scr(p);
        if (lx !== null && Math.hypot(x - lx, y - ly) < 1.2 && i !== to) continue;   // fol. pontok ritkitasa
        run.push([x, y]); lx = x; ly = y;
      }
      flush();
    };
    path(0, n);
    ctx.strokeStyle = "rgba(0,0,0,.55)"; ctx.lineWidth = 15; ctx.stroke();
    // szektoronkent szinezve
    const b1 = track.s1 != null ? Math.round(track.s1 / track.bin) : null;
    const b2 = track.s2 != null ? Math.round(track.s2 / track.bin) : null;
    const segs = b1 != null && b2 != null ? [[0, b1], [b1, b2], [b2, n]] : [[0, n]];
    segs.forEach(([a, b], i) => {
      const yellow = flags.fcy || (segs.length === 3 && flags.sy[i]);
      path(a, b);
      if (yellow) {
        ctx.strokeStyle = `rgba(255,216,77,${0.35 * pulse})`; ctx.lineWidth = 22; ctx.stroke();
        ctx.strokeStyle = "#ffd84d"; ctx.lineWidth = 8;
      } else {
        ctx.strokeStyle = segs.length === 3 ? SEC_BASE[i] : SEC_BASE[0]; ctx.lineWidth = 7;
      }
      ctx.stroke();
    });
    // szektorhatarok + celvonal
    const tick = (bin, color, w) => {
      const p = track.pts[bin % n], q = track.pts[(bin + 2) % n];
      if (!p || !q) return;
      const [x, y] = scr(p), [x2, y2] = scr(q);
      let dx = x2 - x, dy = y2 - y; const l = Math.hypot(dx, dy) || 1; dx /= l; dy /= l;
      ctx.beginPath(); ctx.moveTo(x - dy * 13, y + dx * 13); ctx.lineTo(x + dy * 13, y - dx * 13);
      ctx.strokeStyle = color; ctx.lineWidth = w; ctx.lineCap = "butt"; ctx.stroke(); ctx.lineCap = "round";
      return [x, y, dx, dy];
    };
    const fin = tick(0, "#ffffff", 4);
    if (fin) { tick(0, "rgba(0,0,0,.8)", 1.5); }
    if (segs.length === 3) {
      tick(b1, "rgba(255,255,255,.8)", 2.5);
      tick(b2, "rgba(255,255,255,.8)", 2.5);
      // S1/S2/S3 feliratok a szakaszok kozepen, kifele tolva
      ctx.font = "800 12px system-ui, sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
      segs.forEach(([a, b], i) => {
        const mid = Math.round((a + b) / 2) % n;
        const p = track.pts[mid], q = track.pts[(mid + 2) % n];
        if (!p || !q) return;
        const [x, y] = scr(p), [x2, y2] = scr(q);
        let dx = x2 - x, dy = y2 - y; const l = Math.hypot(dx, dy) || 1; dx /= l; dy /= l;
        const lx = x - dy * 26, ly = y + dx * 26;
        const yellow = flags.fcy || flags.sy[i];
        ctx.fillStyle = yellow ? "#ffd84d" : "rgba(10,12,18,.8)";
        ctx.beginPath(); ctx.roundRect(lx - 14, ly - 9, 28, 18, 6); ctx.fill();
        ctx.fillStyle = yellow ? "#1d1700" : "#c9d2e3";
        ctx.fillText("S" + (i + 1), lx, ly + 0.5);
      });
    }
  }

  function wrapDiff(a, b, L) { let d = a - b; if (L > 0) { d = ((d % L) + L * 1.5) % L - L / 2; } return d; }

  function drawCars(now) {
    const L = track ? track.L : 0;
    const list = [];
    cars.forEach((c) => {
      if (view.only === "cls" && !(c.fl & 4)) return;
      let p;
      if (track && !(c.fl & 2) && track.coverage > 0.6) {
        // kor menti simitott mozgas: a sebesseggel elorebecsul, a korrekciot elosztja
        const target = c.ld + c.spd * Math.min(0.6, (now - c.t) / 1000);
        if (c.dispLd == null || Math.abs(wrapDiff(target, c.dispLd, L)) > 150) c.dispLd = target;
        else c.dispLd += wrapDiff(target, c.dispLd, L) * 0.3;
        p = posAt(c.dispLd);
      }
      if (!p) {
        c.dispX = c.dispX == null ? c.x : c.dispX + (c.x - c.dispX) * 0.25;
        c.dispZ = c.dispZ == null ? c.z : c.dispZ + (c.z - c.dispZ) * 0.25;
        p = [c.dispX, c.dispZ];
      }
      list.push([c, scr(p)]);
    });
    // sorrend: hatul a tobbi, felul en
    list.sort((a, b) => (a[0].fl & 1) - (b[0].fl & 1) || b[0].place - a[0].place);
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    for (const [c, [x, y]] of list) {
      const me = c.fl & 1, pit = c.fl & 2;
      const r = me ? 12 : 9.5;
      ctx.globalAlpha = pit ? 0.35 : 1;
      if (me) {
        ctx.beginPath(); ctx.arc(x, y, r + 6, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(255,77,79,.35)"; ctx.fill();
      }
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
      $("b", d).textContent = flags.fcy ? "FCY" : y ? "SÁRGA" : "zöld";
    });
    $("#m-raw").textContent = flags.raw.length ? "nyers jelzés: " + flags.raw.join(" · ") : "";
    // jelmagyarazat: osztalyonkent darabszam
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
      $("#m-flip").addEventListener("click", () => { view.flip = !view.flip; syncControls(); saveView(); });
      const rb = $("#m-relearn");
      if (App.VIEW || App.DEMO) rb.remove();
      else {
        let armed = 0;
        rb.addEventListener("click", async () => {
          if (Date.now() - armed > 3000) {
            armed = Date.now(); rb.textContent = "Biztos? Koppints újra"; rb.classList.add("on");
            setTimeout(() => { rb.textContent = "↺ Pálya újratanulása"; rb.classList.remove("on"); }, 3000);
            return;
          }
          armed = 0; rb.textContent = "↺ Pálya újratanulása"; rb.classList.remove("on");
          try { await fetch("/api/map-reset", { method: "POST" }); App.toast("A pálya újratanulása elindult"); }
          catch (e) { App.toast("Nincs kapcsolat a PC-vel"); }
        });
      }
      new ResizeObserver(() => { if (visible) resize(); }).observe($("#map"));
    },
    onShow(tab) { visible = tab === "map"; if (visible) resize(); },
    onTrack(m) { setTrack(m); },
    onSlow(m) {
      const now = performance.now();
      const seen = new Set();
      for (const [id, ld, spd, x, z, place, cls, num, fl] of m.cars || []) {
        seen.add(id);
        const c = cars.get(id) || {};
        Object.assign(c, { ld, spd, x, z, place, cls, num, fl, t: now });
        cars.set(id, c);
      }
      for (const id of cars.keys()) if (!seen.has(id)) cars.delete(id);
      if (!track) geo = null;      // palya nelkul az autok kiterjedese a keret
      updateSide(m);
    },
    onLive(on) { if (!on) cars.clear(); },
    frame(now) { if (visible) draw(now); },
  });
})();
