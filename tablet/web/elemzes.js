"use strict";
// Elemzes ful: kanyaronkent hol nyertel / vesztettel a legjobb korodhoz kepest
// (ido, fekpont, csucsponti sebesseg, teljes gaz), es a palya az idovesztes szerint szinezve.

(() => {
  let data = null;            // az utolso "corners" uzenet
  let mode = "last";          // "last" = elozo kor, "cur" = mostani kor (elo)
  let view = "time";          // "time" = kanyaronkenti ido, "bal" = egyensuly & beallitas
  let laps = [];              // a session korei (beallitasok + korido + egyensuly)
  let sel = null;             // kijelolt kanyar (k)
  let visible = false, dirty = true;
  let ctx = null, W = 0, H = 0, DPR = 1, geo = null, geoFor = null;

  const fmtT = (s) => (s == null ? "–" : `${Math.floor(s / 60)}:${(s % 60).toFixed(3).padStart(6, "0")}`);
  const fmtD = (d, dig = 2) => (d == null ? "–" : (d > 0 ? "+" : d < 0 ? "−" : "±") + Math.abs(d).toFixed(dig));
  const dCls = (d, thr = 0.03) => (d == null ? "" : d > thr ? "lose" : d < -thr ? "gain" : "");

  // ------------------------------------------------------------ szoveges ertelmezes
  function verdict(r, m) {
    if (!r || !m || m.dt == null) return "";
    const parts = [];
    const later = r.brake != null && m.brake != null ? r.brake - m.brake : null;   // + = kesobb fekeztel
    const dv = r.vmin != null && m.vmin != null ? m.vmin - r.vmin : null;
    const thr = r.full != null && m.full != null ? m.full - r.full : null;         // + = kesobb teljes gaz
    if (m.dt > 0.04) {
      if (dv != null && dv <= -3 && later != null && later >= 5) parts.push(T("túl későn fékeztél, emiatt lassabb lett a kanyar"));
      else if (dv != null && dv <= -3) parts.push(T("lassabb voltál a csúcsponton ({dv} km/h)", { dv }));
      if (later != null && later <= -5) parts.push(T("{m} m-rel korábban fékeztél", { m: -later }));
      if (thr != null && thr >= 10) parts.push(T("{m} m-rel később adtál teljes gázt", { m: thr }));
      if (!parts.length) parts.push(T("a kijárat / az utána következő egyenes volt lassabb"));
    } else if (m.dt < -0.04) {
      if (dv != null && dv >= 3) parts.push(T("gyorsabb a csúcsponton (+{dv} km/h)", { dv }));
      if (later != null && later >= 5) parts.push(T("{m} m-rel később fékeztél", { m: later }));
      if (thr != null && thr <= -10) parts.push(T("{m} m-rel korábban teljes gáz", { m: -thr }));
      if (!parts.length) parts.push(T("jobb kijárat / egyenes"));
      parts[0] = "✓ " + parts[0];
    } else return T("ugyanolyan, mint a legjobb");
    return parts.join(", ");
  }

  // a: mostani, b: referencia. kind: "brake" (kisebb tav = kesobb fekezes), "full" (nagyobb = kesobb), "v"
  function diffTxt(a, b, kind) {
    if (a == null) return "–";
    const unit = kind === "v" ? "" : " m";
    if (b == null) return `${a}${unit}`;
    const eq = kind === "brake" ? 3 : kind === "full" ? 5 : 2;
    const d = kind === "brake" ? b - a : a - b;
    if (Math.abs(d) < eq) return `${a}${unit}`;
    if (kind === "v") return `${a} <small class="${d > 0 ? "g" : "r"}">(${d > 0 ? "+" : "−"}${Math.abs(d)})</small>`;
    // fekpont: kesobb = jo jel (ha a kanyar nem lett lassabb); teljes gaz: korabban = jo
    const good = kind === "brake" ? d > 0 : d < 0;
    return `${a}${unit} <small class="${good ? "g" : "r"}">${T(d > 0 ? "{m} m később" : "{m} m korábban", { m: Math.abs(d) })}</small>`;
  }

  // ------------------------------------------------------------ tabla
  function render() {
    const bal = view === "bal";
    ["#an-head", "#an-rows", "#an-hint"].forEach((q) => { $(q).hidden = bal; });
    ["#an-bhead", "#an-brows", "#an-bhint"].forEach((q) => { $(q).hidden = !bal; });
    $("#an-mode").style.visibility = bal ? "hidden" : "";
    $(".an-legend").innerHTML = bal
      ? `<span class="bc us">${T("AK = alulkormányzott")}</span><span class="bc os">${T("TK = túlkormányzott")}</span>`
      : `<span>${T("gyorsabb")}</span><i></i><span>${T("lassabb")}</span>`;
    if (bal) return renderBal();
    const box = $("#an-rows"), sum = $("#an-sum"), note = $("#an-note");
    if (!data || !data.ref) {
      box.replaceChildren();
      sum.innerHTML = "";
      note.textContent = T("Az összevetéshez egy érvényes, teljes saját kör kell (box és pályaelhagyás nélkül). Utána a következő köröd már összehasonlítható vele.");
      note.style.display = "";
      return;
    }
    if (!data.corners.length) {
      box.replaceChildren(); sum.innerHTML = "";
      note.textContent = T("Kanyarok felismerése… (az első érvényes körödből)");
      note.style.display = "";
      return;
    }
    const refName = T(data.ref === "prev" ? "az előző legjobb" : "a legjobb");
    let total = null, lapTxt;
    if (mode === "last") {
      if (data.lastIsBest && data.ref !== "prev") {
        note.textContent = T("Az előző köröd a legjobb köröd – a következő kör végén lesz mihez hasonlítani.");
        note.style.display = "";
      } else note.style.display = "none";
      if (data.lastTime != null && data.refTime != null) total = data.lastTime - data.refTime;
      lapTxt = `${T("Előző kör")} <b>${fmtT(data.lastTime)}</b>${data.lastValid === false ? ` <span class="an-bad">${T("érvénytelen")}</span>` : ""}${data.lastIsBest ? ` <span class="an-good">${T("új legjobb!")}</span>` : ""}`;
    } else {
      note.style.display = "none";
      total = data.corners.reduce((s, c) => (c.cur && c.cur.dt != null ? s + c.cur.dt : s), 0);
      lapTxt = `${T("Mostani kör")} <b>${T("eddig")}</b>`;
    }
    sum.innerHTML = `${lapTxt} · ${refName} ${fmtT(data.refTime)} · <b class="${dCls(total, 0.02)}">${fmtD(total, 3)}</b>`;

    // a 3 legnagyobb vesztesegu kanyar kiemelese
    const worst = data.corners.map((c) => [c.k, c[mode] && c[mode].dt]).filter((x) => x[1] != null && x[1] > 0.04)
      .sort((a, b) => b[1] - a[1]).slice(0, 3).map((x) => x[0]);
    box.replaceChildren(...data.corners.map((c) => {
      const r = c.ref, m = c[mode];
      const row = el("div", "an-row" + (sel === c.k ? " sel" : "") + (worst.includes(c.k) ? " worst" : ""));
      row.innerHTML = `
        <div class="an-k">${T("K")}${c.k}</div>
        <div class="an-dt ${dCls(m && m.dt)}">${m ? fmtD(m.dt) : "…"}</div>
        <div>${m ? diffTxt(m.brake, r && r.brake, "brake") : "–"}</div>
        <div>${m ? diffTxt(m.vmin, r && r.vmin, "v") : "–"}</div>
        <div>${m ? diffTxt(m.full, r && r.full, "full") : "–"}</div>
        <div class="an-why">${m ? verdict(r, m) : mode === "cur" ? T("még nem értél ide") : ""}</div>`;
      row.addEventListener("click", () => { sel = sel === c.k ? null : c.k; render(); dirty = true; });
      return row;
    }));
  }

  // ------------------------------------------------------------ egyensuly & beallitas nezet
  function renderBal() {
    const box = $("#an-brows"), sum = $("#an-sum"), note = $("#an-note");
    const cs = (data && data.corners) || [];
    const withBal = cs.filter((c) => c.bal && c.bal.some((x) => x != null));
    const ph = Bal.phases(laps);
    sum.innerHTML = ph.n
      ? `${T("Autó egyensúly")} · ${T("{n} kör alapján", { n: ph.n })}: ` +
        [0, 1, 2].map((i) => `${Bal.PH()[i]} ${Bal.chip(ph.v[i])}`).join(" ")
      : `${T("Autó egyensúly")}`;
    if (!withBal.length && !ph.n) {
      note.textContent = T("Az egyensúly-méréshez legalább egy teljes kör kell (kanyarokban, 0,5 G felett). A demó és az élő adat is méri; régebbi felvételekben nincs ilyen adat.");
      note.style.display = "";
    } else note.style.display = "none";
    const rows = cs.map((c) => {
      const row = el("div", "an-row an-brow" + (sel === c.k ? " sel" : ""));
      const b = c.bal || [null, null, null];
      row.innerHTML = `<div class="an-k">${T("K")}${c.k}</div>` + b.map((v) => `<div>${Bal.chip(v)}</div>`).join("") +
        `<div class="an-why">${Bal.describe(b)}</div>`;
      row.addEventListener("click", () => { sel = sel === c.k ? null : c.k; render(); dirty = true; });
      return row;
    });
    const tips = el("div", "bal-tips");
    tips.innerHTML = Bal.suggest(laps, cs);
    const vars = el("div", "bal-vars");
    vars.innerHTML = Bal.variants(laps);
    box.replaceChildren(...rows, tips, vars);
  }

  // ------------------------------------------------------------ kis terkep
  function resize() {
    const c = $("#an-map"), r = c.getBoundingClientRect();
    DPR = Math.min(2, window.devicePixelRatio || 1);
    W = r.width; H = r.height;
    c.width = Math.round(W * DPR); c.height = Math.round(H * DPR);
    ctx = c.getContext("2d");
    geo = null; dirty = true;
  }
  function viewOpt(t) {
    try { return Object.assign({ rot: 0, flip: false }, JSON.parse(localStorage.getItem("map:" + t.key) || "{}")); }
    catch (e) { return { rot: 0, flip: false }; }
  }
  function makeGeo(t) {
    const o = viewOpt(t);
    const rp = (x, z) => { let u = x, v = -z; for (let k = 0; k < o.rot; k++) [u, v] = [-v, u]; if (o.flip) u = -u; return [u, v]; };
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const p of t.pts) { const [u, v] = rp(p[0], p[1]); x0 = Math.min(x0, u); x1 = Math.max(x1, u); y0 = Math.min(y0, v); y1 = Math.max(y1, v); }
    const pad = 40, s = Math.min((W - 2 * pad) / Math.max(1, x1 - x0), (H - 2 * pad) / Math.max(1, y1 - y0));
    const ox = (W - (x1 - x0) * s) / 2 - x0 * s, oy = (H - (y1 - y0) * s) / 2 - y0 * s;
    return { t, f: (p) => { const [u, v] = rp(p[0], p[1]); return [ox + u * s, oy + v * s]; } };
  }
  function lossColor(ms) {
    if (ms == null) return "rgba(120,128,145,.55)";
    const f = Math.max(-1, Math.min(1, ms / 3));     // +-3 ms / 4 m = teljes skala
    if (Math.abs(f) < 0.12) return "rgba(200,206,220,.75)";
    return f > 0 ? `rgba(255,${Math.round(150 - 90 * f)},${Math.round(150 - 90 * f)},${0.6 + 0.4 * f})`
      : `rgba(${Math.round(150 + 90 * f)},${Math.round(225 + 10 * f)},${Math.round(150 + 40 * f)},${0.6 - 0.4 * f})`;
  }

  function draw() {
    if (!ctx) resize();
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.clearRect(0, 0, W, H);
    const t = App.trackData;
    if (!t || !t.full) {
      ctx.fillStyle = "rgba(154,163,178,.8)"; ctx.font = "600 14px system-ui, sans-serif"; ctx.textAlign = "center";
      ctx.fillText(T("Előbb a pályát kell feltérképezni (Térkép fül)…"), W / 2, H / 2);
      return;
    }
    if (!geo || geoFor !== t) { geo = makeGeo(t); geoFor = t; }
    const n = t.n, P = t.pts.map(geo.f);
    const loss = data && view !== "bal" ? (mode === "last" ? data.lossLast : data.lossCur) : null;
    ctx.lineCap = "round"; ctx.lineJoin = "round";
    // alap
    ctx.beginPath(); P.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.closePath();
    ctx.strokeStyle = "rgba(0,0,0,.6)"; ctx.lineWidth = 16; ctx.stroke();
    // kijelolt kanyar zonaja
    const zone = sel && data ? data.corners.find((c) => c.k === sel) : null;
    if (zone) {
      const a = Math.round(zone.from / t.bin), b = Math.round(zone.to / t.bin), span = (b - a + n) % n || n;
      ctx.beginPath();
      for (let j = 0; j <= span; j++) { const [x, y] = P[(a + j) % n]; j ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }
      ctx.strokeStyle = "rgba(255,255,255,.9)"; ctx.lineWidth = 20; ctx.stroke();
    }
    // idovesztes-szinezes, 2 szakaszonkent
    for (let i = 0; i < n; i += 2) {
      const j = (i + 2) % n;
      ctx.beginPath(); ctx.moveTo(...P[i]); ctx.lineTo(...P[(i + 1) % n]); ctx.lineTo(...P[j]);
      ctx.strokeStyle = loss ? lossColor(loss[i]) : "rgba(200,206,220,.7)"; ctx.lineWidth = 9; ctx.stroke();
    }
    // celvonal
    { const [x, y] = P[0], [x2, y2] = P[2 % n]; let dx = x2 - x, dy = y2 - y; const l = Math.hypot(dx, dy) || 1; dx /= l; dy /= l;
      ctx.beginPath(); ctx.moveTo(x - dy * 12, y + dx * 12); ctx.lineTo(x + dy * 12, y - dx * 12); ctx.strokeStyle = "#fff"; ctx.lineWidth = 3; ctx.lineCap = "butt"; ctx.stroke(); ctx.lineCap = "round"; }
    // sajat auto
    if (App.mapCars) for (const c of App.mapCars.values()) if (c.fl & 1) {
      const i = ((Math.round(c.ld / t.bin) % n) + n) % n, [x, y] = P[i];
      ctx.beginPath(); ctx.arc(x, y, 7, 0, Math.PI * 2); ctx.fillStyle = "#ff4d4f"; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = "#fff"; ctx.stroke();
    }
    // kanyarcimkek kifele tolva
    if (!data) return;
    let cx = 0, cy = 0; P.forEach(([x, y]) => { cx += x; cy += y; }); cx /= n; cy /= n;
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    const placed = [];
    for (const c of data.corners) {
      const i = ((Math.round(c.apex / t.bin) % n) + n) % n, [x, y] = P[i];
      const [xa, ya] = P[(i - 3 + n) % n], [xb, yb] = P[(i + 3) % n];
      let nx = -(yb - ya), ny = xb - xa; const l = Math.hypot(nx, ny) || 1; nx /= l; ny /= l;
      if ((x - cx) * nx + (y - cy) * ny < 0) { nx = -nx; ny = -ny; }       // a palyan kivulre
      const m = c[mode], d = view === "bal" ? null : m && m.dt;
      const bd = view === "bal" ? Bal.dominant(c.bal) : null;
      const txt = bd ? `${T("K")}${c.k} ${Bal.short(bd.v)}` : d == null ? `${T("K")}${c.k}` : `${T("K")}${c.k} ${fmtD(d)}`;
      ctx.font = "800 12px system-ui, sans-serif";
      const w = ctx.measureText(txt).width + 12;
      // ha atfedne egy mar kirakott cimket, kijjebb toljuk
      let dist = 30, lx, ly;
      for (let tries = 0; tries < 5; tries++) {
        lx = x + nx * dist; ly = y + ny * dist;
        if (!placed.some((r) => Math.abs(r[0] - lx) < (r[2] + w) / 2 + 3 && Math.abs(r[1] - ly) < 23)) break;
        dist += 22;
      }
      placed.push([lx, ly, w]);
      if (dist > 30) { ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(lx, ly); ctx.strokeStyle = "rgba(255,255,255,.35)"; ctx.lineWidth = 1; ctx.stroke(); }
      ctx.fillStyle = bd ? Bal.color(bd.v) : d == null ? "rgba(10,12,18,.85)" : d > 0.03 ? "rgba(200,45,50,.92)" : d < -0.03 ? "rgba(30,150,85,.92)" : "rgba(40,46,60,.92)";
      ctx.beginPath(); ctx.roundRect(lx - w / 2, ly - 10, w, 20, 6); ctx.fill();
      if (sel === c.k) { ctx.strokeStyle = "#fff"; ctx.lineWidth = 2; ctx.stroke(); }
      ctx.fillStyle = "#fff"; ctx.fillText(txt, lx, ly + 0.5);
    }
  }

  App.register({
    init() {
      $$("#an-mode button").forEach((b) => b.addEventListener("click", () => {
        mode = b.dataset.m;
        $$("#an-mode button").forEach((x) => x.classList.toggle("on", x === b));
        render(); dirty = true;
      }));
      $$("#an-view button").forEach((b) => b.addEventListener("click", () => {
        view = b.dataset.v;
        $$("#an-view button").forEach((x) => x.classList.toggle("on", x === b));
        render(); dirty = true;
      }));
      new ResizeObserver(() => { if (visible) resize(); }).observe($("#an-map"));
      render();
    },
    onShow(tab) { visible = tab === "an"; if (visible) { resize(); render(); } },
    onTrack() { geo = null; dirty = true; },
    onCorners(m) { data = m; if (visible) render(); dirty = true; },
    onSlow() { dirty = true; },
    onLaps(m) { laps = m.laps || []; if (visible && view === "bal") render(); },
    frame(now) {
      if (visible && dirty) { dirty = false; draw(); }
    },
  });
})();
