"use strict";
// Gorbek ful: ket kor telemetriaja egymason (sebesseg, idokulonbseg, gaz, fek, fokozat, kormany) a palya
// menten, kanyar-nagyitassal, kurzorral es minitérképpel (a ket kor ive), G-G diagram, es kanyaronkent
// a vezetesi szokasok (gurulas, ABS, TC, gazelvetel, fekelengedes, G-kihasznalas).

(() => {
  const COL_A = "#ff4d4f", COL_B = "#7cc4ff";
  const enc = encodeURIComponent;
  const st = {
    lists: {},                 // forras -> [meta]
    cornersBy: {},             // forras -> kanyarok (a korlistaval egyutt jon)
    cache: new Map(),          // "forras|id" -> korgorbe
    src: { a: "live", b: "live" },
    id: { a: "auto", b: "best" },
    A: null, B: null,
    zoom: null,                // null = teljes kor, kulonben {x0, x1, k}
    cur: null,                 // kurzor (m)
    sel: null,                 // eger-huzas kozbeni kijeloles [m, m]
    recs: [],
  };
  let visible = false, dirty = true;
  const cv = {};               // vasznak: {el, ctx, W, H, DPR}

  const fmtLap = (s) => (s == null ? "–" : `${Math.floor(s / 60)}:${(s % 60).toFixed(3).padStart(6, "0")}`);
  const sign = (d, dig = 2) => (d == null ? "–" : (d > 0 ? "+" : d < 0 ? "−" : "±") + Math.abs(d).toFixed(dig));

  // ------------------------------------------------------------ adatok
  const listUrl = (src) => (src === "live" ? (App.REC ? `/api/traces?rec=${enc(App.REC)}` : "api/traces")
    : `/api/traces?rec=${enc(src.slice(4))}`);
  const traceUrl = (src, id) => (src === "live" ? (App.REC ? `/api/trace?rec=${enc(App.REC)}&id=${id}` : `api/trace?id=${id}`)
    : `/api/trace?rec=${enc(src.slice(4))}&id=${id}`);

  async function loadList(src) {
    try {
      const j = await (await fetch(listUrl(src), { cache: "no-store" })).json();
      st.lists[src] = j.traces || [];
      if (j.corners && j.corners.length) st.cornersBy[src] = j.corners;
    } catch (e) { st.lists[src] = st.lists[src] || []; }
    return st.lists[src];
  }
  async function loadTrace(src, id) {
    const key = src + "|" + id;
    if (st.cache.has(key)) return st.cache.get(key);
    try {
      const r = await fetch(traceUrl(src, id), { cache: "no-store" });
      if (!r.ok) return null;
      const tr = await r.json();
      st.cache.set(key, tr);
      if (st.cache.size > 40) st.cache.delete(st.cache.keys().next().value);
      return tr;
    } catch (e) { return null; }
  }
  // a valasztott kor azonositoja: "auto" = legutobbi, "best" = legjobb ervenyes
  function resolve(list, id, not) {
    if (!list || !list.length) return null;
    if (id === "auto") return list[list.length - 1].id;
    if (id === "best") {
      const ok = list.filter((m) => m.valid !== false && !m.pit && m.time && m.id !== not);
      const pool = ok.length ? ok : list.filter((m) => m.time && m.id !== not);
      return pool.length ? pool.reduce((a, b) => (b.time < a.time ? b : a)).id : null;
    }
    return +id;
  }
  async function refresh() {
    let aId = null;
    for (const w of ["a", "b"]) {
      const list = st.lists[st.src[w]] || await loadList(st.src[w]);
      // az automatikus B ne legyen ugyanaz a kor, mint az A (pl. ha a legutobbi kor epp a legjobb)
      const not = w === "b" && st.src.b === st.src.a ? aId : null;
      const id = st.id[w] === "none" ? null : resolve(list, st.id[w], not);
      if (w === "a") aId = id;
      st[w.toUpperCase()] = id != null ? await loadTrace(st.src[w], id) : null;
    }
    if (st.A && st.B && st.A.n !== st.B.n) {
      App.toast(T("A két kör más pályáról / pályahosszról van – nem vethető össze."));
      st.B = null;
    }
    fillSelects();
    dirty = true;
  }

  // ------------------------------------------------------------ valasztok
  function srcOptions() {
    const opts = [["live", App.REC ? T("Ez a felvétel") : T("Ez a session")]];
    const tk = trackName();
    for (const r of st.recs) {
      if (r.name === App.REC || r.recording) continue;
      if (tk && r.key && r.key.split("|")[0] !== tk) continue;
      opts.push(["rec:" + r.name, `${r.started || ""} · ${r.label || r.name}`]);
    }
    return opts;
  }
  function trackName() {
    const t = App.trackData;
    return t && t.key ? t.key.split("|")[0] : null;
  }
  function lapLabel(m) {
    const tags = [];
    if (m.valid === false) tags.push(T("érv."));
    if (m.pit) tags.push(T("box"));
    return `${m.lap != null ? T("{n}. kör", { n: m.lap }) : "#" + m.id} · ${fmtLap(m.time)}${tags.length ? " (" + tags.join(", ") + ")" : ""}`;
  }
  function fillSelects() {
    for (const w of ["a", "b"]) {
      const ss = $(`#tr-src-${w}`), ls = $(`#tr-lap-${w}`);
      const so = srcOptions();
      if (ss.dataset.key !== JSON.stringify(so)) {
        ss.dataset.key = JSON.stringify(so);
        ss.replaceChildren(...so.map(([v, t]) => { const o = el("option", "", t); o.value = v; return o; }));
      }
      ss.value = st.src[w];
      const list = st.lists[st.src[w]] || [];
      const lo = [[w === "a" ? "auto" : "best", w === "a" ? T("Legutóbbi kör (automatikus)") : T("Legjobb kör (automatikus)")]];
      if (w === "b") lo.push(["none", T("— nincs —")]);
      for (const m of list.slice().reverse()) lo.push([String(m.id), lapLabel(m)]);
      const key = JSON.stringify(lo);
      if (ls.dataset.key !== key) {
        ls.dataset.key = key;
        ls.replaceChildren(...lo.map(([v, t]) => { const o = el("option", "", t); o.value = v; return o; }));
      }
      ls.value = st.id[w];
    }
    const sum = $("#tr-sum");
    if (st.A && st.B) {
      const d = st.A.time - st.B.time;
      sum.innerHTML = `<b style="color:${COL_A}">A</b> ${fmtLap(st.A.time)} · <b style="color:${COL_B}">B</b> ${fmtLap(st.B.time)} · <b class="${d > 0.005 ? "lose" : d < -0.005 ? "gain" : ""}">${sign(d, 3)}</b>`;
    } else sum.innerHTML = st.A ? `<b style="color:${COL_A}">A</b> ${fmtLap(st.A.time)}` : "";
  }

  // ------------------------------------------------------------ segedfuggvenyek a gorbekhez
  const L = (tr) => tr.n * tr.bin;
  const idx = (tr, x) => ((Math.round(x / tr.bin) % tr.n) + tr.n) % tr.n;
  function val(tr, ch, x) {
    const a = tr[ch];
    if (!a) return null;
    const f = x / tr.bin, i0 = Math.floor(f), w = f - i0;
    const v0 = a[((i0 % tr.n) + tr.n) % tr.n], v1 = a[(((i0 + 1) % tr.n) + tr.n) % tr.n];
    if (v0 == null) return v1;
    if (v1 == null) return v0;
    return v0 + (v1 - v0) * w;
  }
  function timeAt(tr, x) {        // mp, a celvonalon atnyulo nagyitasnal folytonosan
    const lap = Math.floor(x / L(tr));
    const xs = x - lap * L(tr);
    const v = val(tr, "s", xs);
    return v == null ? null : v / 1000 + lap * tr.time;
  }
  function corners() {
    const c = App.corners;
    if (c && c.corners && c.corners.length) return c.corners;
    return st.cornersBy[st.src.a] || st.cornersBy.live || [];
  }
  function range() {
    const tr = st.A || st.B;
    if (!tr) return [0, 1];
    if (st.zoom) return [st.zoom.x0, st.zoom.x1];
    return [0, L(tr)];
  }

  // ------------------------------------------------------------ vezetesi szokasok egy szakaszon
  function analyzeZone(tr, x0, x1, apex) {
    const b = tr.bin, out = { coastM: 0, coastS: 0, absM: 0, tcM: 0, lifts: [], brake: null, trail: null,
      peak: 0, vmin: null, vminX: null, full: null, minGear: null, gSum: 0, gN: 0 };
    let firstBrake = null, lastHigh = null, releaseEnd = null, thrMax = 0, liftFrom = null;
    for (let x = x0; x <= x1; x += b) {
      const v = val(tr, "v", x) / 10, thr = val(tr, "thr", x), brk = val(tr, "brk", x);
      const i = idx(tr, x);
      if (v == null || thr == null || brk == null) continue;
      if (out.vmin == null || v < out.vmin) { out.vmin = v; out.vminX = x; }
      if (brk >= 15 && firstBrake == null && (apex == null || x <= apex)) firstBrake = x;
      if (brk > out.peak) out.peak = brk;
      if (tr.abs && tr.abs[i]) out.absM += b;
      if (tr.tc && tr.tc[i]) out.tcM += b;
      const g = tr.g ? tr.g[i] : null;
      if (g && (out.minGear == null || g < out.minGear)) out.minGear = g;
      const la = val(tr, "la", x), lo = val(tr, "lo", x);
      if (la != null && lo != null && (brk > 10 || Math.abs(la) > 50)) { out.gSum += Math.hypot(la, lo) / 100; out.gN++; }
    }
    // fekelengedes: a csucs 80%-atol a 5% ala eseseig
    if (firstBrake != null) {
      out.brake = apex != null ? apex - firstBrake : null;
      for (let x = firstBrake; x <= x1; x += b) {
        const brk = val(tr, "brk", x);
        if (brk >= out.peak * 0.8) lastHigh = x;
        if (lastHigh != null && brk < 5) { releaseEnd = x; break; }
      }
      if (lastHigh != null && releaseEnd != null) out.trail = releaseEnd - lastHigh;
    }
    // teljes gaz a tenyleges legkisebb sebesseg utan
    const from = out.vminX ?? x0;
    for (let x = from; x <= x1; x += b) {
      if (val(tr, "thr", x) >= 95) { out.full = apex != null ? x - apex : x - from; break; }
    }
    // gurulas: a fekezes kezdetetol a teljes gazig se gaz, se fek
    const cEnd = out.full != null ? (apex != null ? apex + out.full : from + out.full) : x1;
    for (let x = firstBrake ?? x0; x <= cEnd; x += b) {
      const v = val(tr, "v", x) / 10, thr = val(tr, "thr", x), brk = val(tr, "brk", x);
      if (thr < 5 && brk < 5 && v > 30) { out.coastM += b; out.coastS += b / (v / 3.6); }
    }
    // gazelvetel a kijaraton: mar volt legalabb 60%, majd 25 ponttal visszaesik, aztan ujra no.
    // Nem szamit: a felvaltaskori gazelvetel (a jatek gazjeleben benne van) es a rovid (< 8 m) tuskek.
    const gearAt = (x) => (tr.g ? tr.g[idx(tr, x)] : null);
    for (let x = from; x <= x1; x += b) {
      const thr = val(tr, "thr", x);
      if (thr > thrMax) thrMax = thr;
      if (thrMax >= 60 && liftFrom == null && thr < thrMax - 25) liftFrom = { x, max: thrMax, min: thr, g0: gearAt(x - 2 * b), brk: 0 };
      if (liftFrom) {
        if (thr < liftFrom.min) liftFrom.min = thr;
        liftFrom.brk = Math.max(liftFrom.brk, val(tr, "brk", x) || 0);
        if (thr >= liftFrom.min + 15) {
          const shift = gearAt(x + 2 * b) !== liftFrom.g0;
          if (x - liftFrom.x >= 8 && !shift && liftFrom.brk < 5) out.lifts.push({ ...liftFrom, at: apex != null ? liftFrom.x - apex : null });
          liftFrom = null; thrMax = thr;
        }
      }
    }
    out.gAvg = out.gN ? out.gSum / out.gN : null;
    return out;
  }
  function zoneOf(c, tr) {
    let x0 = c.from, x1 = c.to;
    if (x1 <= x0) x1 += L(tr);
    let apex = c.apex;
    if (apex < x0) apex += L(tr);
    return [x0, x1, apex];
  }
  // egy kanyar uzenetei (A, osszevetve B-vel)
  function habitLines(a, b) {
    const out = [];
    const cmp = (va, vb, f) => (vb == null || va == null ? "" : ` <small>(B: ${f(vb)})</small>`);
    if (a.coastS >= 0.12) out.push([a.coastS >= 0.3 ? "bad" : "warn", T("Gurulás {m} m ({s} mp) – se gáz, se fék", { m: Math.round(a.coastM), s: a.coastS.toFixed(2) }) + cmp(a.coastS, b && b.coastS, (x) => x.toFixed(2) + " s")]);
    if (a.absM >= 8) out.push(["warn", T("ABS {m} m – túl erős fékezés?", { m: Math.round(a.absM) }) + cmp(a.absM, b && b.absM, (x) => Math.round(x) + " m")]);
    if (a.tcM >= 8) out.push(["warn", T("TC {m} m – korai vagy hirtelen gáz", { m: Math.round(a.tcM) }) + cmp(a.tcM, b && b.tcM, (x) => Math.round(x) + " m")]);
    for (const l of a.lifts.slice(0, 2)) out.push(["warn", T("Gázelvétel a kijáraton: {a}% → {b}%", { a: Math.round(l.max), b: Math.round(l.min) })]);
    if (a.trail != null && a.peak > 30) {
      if (a.trail >= 25) out.push(["good", T("Fokozatos fékelengedés (trail braking) {m} m", { m: Math.round(a.trail) }) + cmp(a.trail, b && b.trail, (x) => Math.round(x) + " m")]);
      else if (a.trail <= 8) out.push(["warn", T("Hirtelen fékelengedés ({m} m)", { m: Math.round(a.trail) }) + cmp(a.trail, b && b.trail, (x) => Math.round(x) + " m")]);
    }
    if (b && a.vmin != null && b.vmin != null && Math.abs(a.vmin - b.vmin) >= 3) {
      const d = a.vmin - b.vmin;
      out.push([d > 0 ? "good" : "warn", T("Csúcssebesség {a} km/h (B: {b})", { a: Math.round(a.vmin), b: Math.round(b.vmin) })]);
    }
    if (b && a.minGear && b.minGear && a.minGear !== b.minGear) out.push(["", T("Legkisebb fokozat: {a} (B: {b})", { a: a.minGear, b: b.minGear })]);
    if (b && a.gAvg && b.gAvg && Math.abs(a.gAvg - b.gAvg) >= 0.08) {
      out.push([a.gAvg > b.gAvg ? "good" : "warn", T("Átlagos G a kanyarban {a} (B: {b}) – {w}", { a: a.gAvg.toFixed(2), b: b.gAvg.toFixed(2), w: a.gAvg > b.gAvg ? T("jobban kihasználod a tapadást") : T("maradt még tapadás") })]);
    }
    return out;
  }
  function renderHabits() {
    const box = $("#tr-habits"), title = $("#tr-hab-title");
    const A = st.A, B = st.B;
    if (!A) { box.replaceChildren(el("div", "tr-empty", T("Még nincs rögzített kör. A kör végén magától megjelenik."))); return; }
    const cs = corners();
    if (!cs.length) { box.replaceChildren(el("div", "tr-empty", T("Kanyarok felismerése… (az első érvényes körödből)"))); return; }
    const rows = [];
    if (st.zoom && st.zoom.k) {
      const c = cs.find((x) => x.k === st.zoom.k);
      const [x0, x1, apex] = zoneOf(c, A);
      const a = analyzeZone(A, x0, x1, apex), b = B ? analyzeZone(B, x0, x1, apex) : null;
      title.textContent = T("VEZETÉSI SZOKÁSOK · {k}", { k: T("K") + c.k });
      const ta = timeAt(A, x1) - timeAt(A, x0), tb = B ? timeAt(B, x1) - timeAt(B, x0) : null;
      if (tb != null) {
        const h = el("div", "tr-hrow head");
        h.innerHTML = `${T("Kanyaridő")}: <b class="${ta - tb > 0.01 ? "lose" : ta - tb < -0.01 ? "gain" : ""}">${sign(ta - tb)}</b> s`;
        rows.push(h);
      }
      const stat = (lbl, va, vb, f) => {
        const d = el("div", "tr-hrow stat");
        d.innerHTML = `<span>${lbl}</span><b style="color:${COL_A}">${va == null ? "–" : f(va)}</b>${B ? `<b style="color:${COL_B}">${vb == null ? "–" : f(vb)}</b>` : ""}`;
        return d;
      };
      rows.push(stat(T("Fékpont (m a csúcs előtt)"), a.brake, b && b.brake, (x) => Math.round(x)),
        stat(T("Csúcssebesség"), a.vmin, b && b.vmin, (x) => Math.round(x) + " km/h"),
        stat(T("Teljes gáz (m a csúcs után)"), a.full, b && b.full, (x) => Math.round(x)),
        stat(T("Gurulás"), a.coastS, b && b.coastS, (x) => x.toFixed(2) + " s"),
        stat(T("Átlagos G"), a.gAvg, b && b.gAvg, (x) => x.toFixed(2)));
      const lines = habitLines(a, b);
      if (!lines.length) rows.push(el("div", "tr-hrow good", "✓ " + T("Nincs feltűnő hiba ebben a kanyarban.")));
      for (const [cls, html] of lines) { const d = el("div", "tr-hrow " + cls); d.innerHTML = html; rows.push(d); }
    } else {
      title.textContent = T("VEZETÉSI SZOKÁSOK · TELJES KÖR");
      let coast = 0, absM = 0, tcM = 0, coastB = 0;
      for (const c of cs) {
        const [x0, x1, apex] = zoneOf(c, A);
        const a = analyzeZone(A, x0, x1, apex), b = B ? analyzeZone(B, x0, x1, apex) : null;
        coast += a.coastS; absM += a.absM; tcM += a.tcM; if (b) coastB += b.coastS;
        const lines = habitLines(a, b).filter(([cls]) => cls === "bad" || cls === "warn");
        const d = el("div", "tr-hrow corner" + (lines.length ? "" : " ok"));
        const dt = B ? (timeAt(A, x1) - timeAt(A, x0)) - (timeAt(B, x1) - timeAt(B, x0)) : null;
        d.innerHTML = `<b>${T("K")}${c.k}</b>${dt != null ? ` <span class="${dt > 0.01 ? "lose" : dt < -0.01 ? "gain" : ""}">${sign(dt)}</span>` : ""} ` +
          (lines.length ? lines.map(([, h]) => h.replace(/ <small>.*<\/small>/, "")).join(" · ") : "✓");
        d.addEventListener("click", () => zoomTo(c.k));
        rows.push(d);
      }
      const s = el("div", "tr-hrow head");
      s.innerHTML = `${T("Összesen")}: ${T("gurulás")} <b>${coast.toFixed(2)} s</b>${B ? ` <small>(B: ${coastB.toFixed(2)})</small>` : ""} · ABS <b>${Math.round(absM)} m</b> · TC <b>${Math.round(tcM)} m</b>`;
      rows.unshift(s);
    }
    box.replaceChildren(...rows);
  }

  // ------------------------------------------------------------ kanyar-chipek, nagyitas
  function renderChips() {
    const box = $("#tr-corners");
    const cs = corners();
    const key = cs.map((c) => c.k).join(",") + "|" + (st.zoom ? st.zoom.k : "");
    if (box.dataset.key === key) return;
    box.dataset.key = key;
    const mk = (label, k) => {
      const b = el("button", "mbtn small" + ((st.zoom ? st.zoom.k : null) === k ? " on" : ""), label);
      b.addEventListener("click", () => zoomTo(k));
      return b;
    };
    const hint = el("span", "tr-zhint", T("Húzással kijelölhetsz, görgővel nagyíthatsz (Shift+görgő: mozgatás), dupla kattintás: teljes kör · érintéssel: két ujjal csippents"));
    box.replaceChildren(mk(T("Teljes kör"), null), ...cs.map((c) => mk(T("K") + c.k, c.k)), hint);
  }
  function zoomTo(k) {
    const tr = st.A || st.B;
    if (!k || !tr) { st.zoom = null; }
    else {
      const c = corners().find((x) => x.k === k);
      if (!c) return;
      const [x0, x1] = zoneOf(c, tr);
      st.zoom = { x0: x0 - 20, x1: x1 + 10, k };
      st.cur = null;
    }
    renderChips();
    dirty = true;
  }

  // ------------------------------------------------------------ rajzolas: csatornak
  const ROWS = [
    { ch: "v", h: 0.28, lbl: () => T("Sebesség") + " km/h", min: 0, max: null, f: (x) => x / 10 },
    { ch: "dt", h: 0.12, lbl: () => T("Időkülönbség A−B") + " s" },
    { ch: "thr", h: 0.14, lbl: () => T("Gáz") + " %", min: 0, max: 100, flag: "tc", flagCol: "#ffb14d" },
    { ch: "brk", h: 0.14, lbl: () => T("Fék") + " %", min: 0, max: 100, flag: "abs", flagCol: "#ffd84d" },
    { ch: "g", h: 0.12, lbl: () => T("Fokozat"), min: 0, max: null, step: true },
    { ch: "st", h: 0.14, lbl: () => T("Kormány") + " %", min: -100, max: 100, opt: true },
  ];
  function setupCanvas(id) {
    const c = $(id), r = c.getBoundingClientRect();
    const DPR = Math.min(2, window.devicePixelRatio || 1);
    c.width = Math.round(r.width * DPR); c.height = Math.round(r.height * DPR);
    const ctx = c.getContext("2d");
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    return (cv[id] = { el: c, ctx, W: r.width, H: r.height });
  }
  function drawChart() {
    const { ctx, W, H } = setupCanvas("#tr-canvas");
    ctx.clearRect(0, 0, W, H);
    const A = st.A, B = st.B, any = A || B;
    if (!any) {
      ctx.fillStyle = "rgba(154,163,178,.8)"; ctx.font = "600 14px system-ui, sans-serif"; ctx.textAlign = "center";
      ctx.fillText(T("Még nincs rögzített kör. A kör végén magától megjelenik."), W / 2, H / 2);
      return;
    }
    const rows = ROWS.filter((r) => !(r.opt && !(A && A[r.ch]) && !(B && B[r.ch])) && !(r.ch === "dt" && !(A && B)));
    const tot = rows.reduce((s, r) => s + r.h, 0);
    const [x0, x1] = range();
    const padL = 44, padR = 8, top = 16;
    const X = (x) => padL + (x - x0) / (x1 - x0) * (W - padL - padR);
    st.X = X; st.padL = padL; st.padR = padR; st.W = W;
    const step = Math.max(any.bin, (x1 - x0) / (W - padL - padR));      // ~1 minta / px
    // kanyar-savok
    ctx.font = "800 10px system-ui, sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "top";
    for (const c of corners()) {
      for (const off of [0, L(any), -L(any)]) {
        let a = c.from + off, b = c.to + off;
        if (b <= a) b += L(any);
        if (b < x0 || a > x1) continue;
        ctx.fillStyle = c.k % 2 ? "rgba(255,255,255,.035)" : "rgba(255,255,255,.065)";
        ctx.fillRect(X(Math.max(a, x0)), top, X(Math.min(b, x1)) - X(Math.max(a, x0)), H - top);
        const ap = c.apex + off + (c.apex + off < a ? L(any) : 0);
        if (ap >= x0 && ap <= x1) {
          ctx.strokeStyle = "rgba(255,255,255,.18)"; ctx.setLineDash([3, 4]);
          ctx.beginPath(); ctx.moveTo(X(ap), top); ctx.lineTo(X(ap), H); ctx.stroke(); ctx.setLineDash([]);
          ctx.fillStyle = "rgba(201,210,227,.9)"; ctx.fillText(T("K") + c.k, X(ap), 2);
        }
      }
    }
    let y = top;
    const hAvail = H - top - 4;
    for (const r of rows) {
      const h = hAvail * r.h / tot, y0 = y + 4, y1 = y + h - 4;
      ctx.strokeStyle = "rgba(255,255,255,.08)"; ctx.beginPath(); ctx.moveTo(padL, y + h); ctx.lineTo(W - padR, y + h); ctx.stroke();
      ctx.fillStyle = "rgba(154,163,178,.85)"; ctx.font = "700 10px system-ui, sans-serif"; ctx.textAlign = "left"; ctx.textBaseline = "top";
      ctx.fillText(r.lbl().toUpperCase(), padL + 4, y + 3);
      if (r.ch === "dt") drawDelta(ctx, A, B, x0, x1, step, X, y0 + 10, y1);
      else {
        let lo = r.min, hi = r.max;
        if (hi == null) {
          hi = 1;
          for (const tr of [A, B]) if (tr && tr[r.ch]) for (let x = x0; x <= x1; x += step) { const v = val(tr, r.ch, x); if (v != null && v > hi) hi = v; }
          if (r.ch === "v") { lo = Infinity; for (const tr of [A, B]) if (tr) for (let x = x0; x <= x1; x += step) { const v = val(tr, "v", x); if (v != null && v < lo) lo = v; } lo = Math.max(0, lo - 100); }
          if (r.ch === "g") { hi = Math.max(hi, 6); lo = 0.5; }
        }
        const Y = (v) => y1 - (v - lo) / (hi - lo || 1) * (y1 - y0 - 10);
        // tengelyfeliratok
        ctx.fillStyle = "rgba(154,163,178,.7)"; ctx.textAlign = "right"; ctx.textBaseline = "middle"; ctx.font = "600 9.5px system-ui, sans-serif";
        const f = r.f || ((x) => x);
        ctx.fillText(Math.round(f(hi)), padL - 4, Y(hi)); ctx.fillText(Math.round(f(lo)), padL - 4, Y(lo));
        if (r.min === -100) { ctx.strokeStyle = "rgba(255,255,255,.12)"; ctx.beginPath(); ctx.moveTo(padL, Y(0)); ctx.lineTo(W - padR, Y(0)); ctx.stroke(); }
        for (const [tr, col, dash] of [[B, COL_B, [5, 3]], [A, COL_A, []]]) {
          if (!tr || !tr[r.ch]) continue;
          ctx.strokeStyle = col; ctx.lineWidth = 1.6; ctx.setLineDash(dash);
          ctx.beginPath();
          let pen = false, prev = null;
          for (let x = x0; x <= x1; x += step) {
            const v = r.step ? tr[r.ch][idx(tr, x)] : val(tr, r.ch, x);
            if (v == null) { pen = false; continue; }
            const px = X(x), py = Y(v);
            if (!pen) { ctx.moveTo(px, py); pen = true; }
            else if (r.step && prev != null && prev !== py) { ctx.lineTo(px, prev); ctx.lineTo(px, py); }
            else ctx.lineTo(px, py);
            prev = py;
          }
          ctx.stroke(); ctx.setLineDash([]);
          // ABS / TC jelzes a sor aljan
          if (r.flag && tr[r.flag]) {
            ctx.fillStyle = r.flagCol;
            const yy = tr === A ? y1 - 2 : y1 - 6;
            for (let x = x0; x <= x1; x += any.bin) if (tr[r.flag][idx(tr, x)]) ctx.fillRect(X(x), yy, Math.max(1.5, X(x + any.bin) - X(x)), 3);
          }
        }
      }
      y += h;
    }
    // jelmagyarazat
    ctx.textAlign = "right"; ctx.textBaseline = "top"; ctx.font = "700 10px system-ui, sans-serif";
    ctx.fillStyle = "#ffd84d"; ctx.fillText("▬ ABS", W - padR - 4, top + 2);
    ctx.fillStyle = "#ffb14d"; ctx.fillText("▬ TC", W - padR - 50, top + 2);
    // kijeloles (huzas kozben)
    if (st.sel) {
      const a = X(Math.max(x0, st.sel[0])), b = X(Math.min(x1, st.sel[1]));
      ctx.fillStyle = "rgba(120,170,255,.16)"; ctx.fillRect(a, top, b - a, H - top);
      ctx.strokeStyle = "rgba(120,170,255,.7)"; ctx.lineWidth = 1; ctx.strokeRect(a + 0.5, top + 0.5, b - a - 1, H - top - 1);
    }
    // kurzor
    if (st.cur != null && st.cur >= x0 && st.cur <= x1) {
      ctx.strokeStyle = "rgba(255,255,255,.8)"; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(X(st.cur), top); ctx.lineTo(X(st.cur), H); ctx.stroke();
    }
    // tavolsag-tengely (m) a legaljan
    ctx.fillStyle = "rgba(154,163,178,.6)"; ctx.font = "600 9px system-ui, sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "bottom";
    const span = x1 - x0, pxPerM = (W - padL - padR) / span;
    const tick = [25, 50, 100, 200, 250, 500, 1000, 2000].find((t) => t * pxPerM >= 64) || 2000;   // legalabb 64 px
    for (let m = Math.ceil(x0 / tick) * tick; m <= x1; m += tick) ctx.fillText(((m % L(any)) + L(any)) % L(any) + " m", X(m), H);
  }
  function drawDelta(ctx, A, B, x0, x1, step, X, y0, y1) {
    const t0a = timeAt(A, x0), t0b = timeAt(B, x0);
    const pts = [];
    let lo = 0, hi = 0;
    for (let x = x0; x <= x1; x += step) {
      const a = timeAt(A, x), b = timeAt(B, x);
      if (a == null || b == null) continue;
      const d = (a - t0a) - (b - t0b);
      pts.push([x, d]); lo = Math.min(lo, d); hi = Math.max(hi, d);
    }
    // 5 pontos median: egy-egy szakasz elcsuszott idobelyege (pl. palyaelhagyasnal) ne adjon tuskeot
    const med = pts.map((p, i) => {
      const w = pts.slice(Math.max(0, i - 2), i + 3).map((q) => q[1]).sort((u, v) => u - v);
      return [p[0], w[w.length >> 1]];
    });
    pts.splice(0, pts.length, ...med);
    lo = Math.min(0, ...pts.map((p) => p[1])); hi = Math.max(0, ...pts.map((p) => p[1]));
    const m = Math.max(0.05, Math.abs(lo), Math.abs(hi));
    const Y = (d) => (y0 + y1) / 2 - d / m * (y1 - y0) / 2;
    ctx.strokeStyle = "rgba(255,255,255,.2)"; ctx.beginPath(); ctx.moveTo(X(x0), Y(0)); ctx.lineTo(X(x1), Y(0)); ctx.stroke();
    ctx.lineWidth = 1.8;
    for (let i = 1; i < pts.length; i++) {
      ctx.strokeStyle = pts[i][1] > pts[i - 1][1] ? "#ff6b6d" : "#5ee39a";      // no: A veszit, csokken: A nyer
      ctx.beginPath(); ctx.moveTo(X(pts[i - 1][0]), Y(pts[i - 1][1])); ctx.lineTo(X(pts[i][0]), Y(pts[i][1])); ctx.stroke();
    }
    ctx.fillStyle = "rgba(154,163,178,.7)"; ctx.textAlign = "right"; ctx.textBaseline = "middle"; ctx.font = "600 9.5px system-ui, sans-serif";
    ctx.fillText("+" + m.toFixed(2), 40, Y(m)); ctx.fillText("−" + m.toFixed(2), 40, Y(-m));
  }

  // ------------------------------------------------------------ minitérkép a ket kor ivevel
  function drawMap() {
    const { ctx, W, H } = setupCanvas("#tr-map");
    ctx.clearRect(0, 0, W, H);
    const t = App.trackData, tr = st.A || st.B;
    if (!t || !t.full || !tr || t.n !== tr.n) return;
    const [x0, x1] = range();
    const pts = [];
    const n = t.n;
    const sel = [];
    for (let x = x0; x <= x1; x += tr.bin) sel.push(idx(tr, x));
    const box = st.zoom ? sel : t.pts.map((_, i) => i);
    let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
    for (const i of box) { const [x, z] = t.pts[i]; a0 = Math.min(a0, x); a1 = Math.max(a1, x); b0 = Math.min(b0, -z); b1 = Math.max(b1, -z); }
    const pad = 18, s = Math.min((W - 2 * pad) / Math.max(1, a1 - a0), (H - 2 * pad - 30) / Math.max(1, b1 - b0));
    const P = (x, z) => [pad + (x - a0) * s + (W - 2 * pad - (a1 - a0) * s) / 2, pad + (-z - b0) * s + (H - 2 * pad - 30 - (b1 - b0) * s) / 2];
    ctx.lineCap = "round"; ctx.lineJoin = "round";
    // aszfalt (szelekkel, ha nagyitva)
    ctx.beginPath();
    for (let i = 0; i <= n; i++) { const [x, z] = t.pts[i % n]; const [px, py] = P(x, z); i ? ctx.lineTo(px, py) : ctx.moveTo(px, py); }
    ctx.strokeStyle = "rgba(255,255,255,.14)"; ctx.lineWidth = st.zoom && t.edges ? Math.max(4, 11 * s) : 6; ctx.stroke();
    if (st.zoom && t.edges) {
      for (const side of [0, 1]) {
        ctx.beginPath();
        sel.forEach((i, k) => { const o = t.edges[i][side]; const [px, py] = P(t.pts[i][0] + t.nx[i] * o, t.pts[i][1] + t.nz[i] * o); k ? ctx.lineTo(px, py) : ctx.moveTo(px, py); });
        ctx.strokeStyle = "rgba(235,240,250,.6)"; ctx.lineWidth = 1.2; ctx.stroke();
      }
    }
    // a ket kor ive (ha van oldaleltolas-adat), kulonben a kozepvonal kiemelve
    for (const [r, col] of [[st.B, COL_B], [st.A, COL_A]]) {
      if (!r) continue;
      ctx.beginPath();
      sel.forEach((i, k) => {
        const o = r.off && r.off[i] != null ? r.off[i] / 10 : 0;
        const [px, py] = P(t.pts[i][0] + t.nx[i] * o, t.pts[i][1] + t.nz[i] * o);
        k ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
      });
      ctx.strokeStyle = col; ctx.lineWidth = st.zoom ? 2.2 : 3; ctx.stroke();
    }
    if (st.cur != null) {
      const i = idx(tr, st.cur);
      for (const [r, col] of [[st.B, COL_B], [st.A, COL_A]]) {
        if (!r) continue;
        const o = r.off && r.off[i] != null ? r.off[i] / 10 : 0;
        const [px, py] = P(t.pts[i][0] + t.nx[i] * o, t.pts[i][1] + t.nz[i] * o);
        ctx.beginPath(); ctx.arc(px, py, 5, 0, Math.PI * 2); ctx.fillStyle = col; ctx.fill(); ctx.strokeStyle = "#fff"; ctx.lineWidth = 1.5; ctx.stroke();
      }
    }
    if (st.zoom && !(st.A && st.A.off) && !(st.B && st.B.off)) {
      ctx.fillStyle = "rgba(154,163,178,.8)"; ctx.font = "600 11px system-ui, sans-serif"; ctx.textAlign = "center";
      ctx.fillText(T("(ehhez a körhöz nincs ív-adat)"), W / 2, 14);
    }
  }
  function renderReadout() {
    const box = $("#tr-read");
    if (st.cur == null || !(st.A || st.B)) { box.innerHTML = `<span class="lbl hint">${T("Koppints / húzd az ujjad a görbéken: itt látod az értékeket.")}</span>`; return; }
    const x = st.cur, row = (lbl, f) => `<span>${lbl}</span>${[st.A, st.B].map((tr, i) => `<b style="color:${i ? COL_B : COL_A}">${tr ? f(tr) : ""}</b>`).join("")}`;
    const num = (tr, ch, d = 0, sc = 1) => { const v = val(tr, ch, x); return v == null ? "–" : (v / sc).toFixed(d); };
    let html = `<div class="tr-rhead">${Math.round(((x % L(st.A || st.B)) + L(st.A || st.B)) % L(st.A || st.B))} m</div>`;
    html += row(T("Sebesség"), (tr) => num(tr, "v", 0, 10) + " km/h");
    html += row(T("Gáz"), (tr) => num(tr, "thr") + "%");
    html += row(T("Fék"), (tr) => num(tr, "brk") + "%");
    html += row(T("Fokozat"), (tr) => (tr.g ? tr.g[idx(tr, x)] ?? "–" : "–"));
    html += row(T("Kormány"), (tr) => (tr.st ? num(tr, "st") + "%" : "–"));
    html += row("G", (tr) => (tr.la ? `${num(tr, "la", 2, 100)} / ${num(tr, "lo", 2, 100)}` : "–"));
    if (st.A && st.B) {
      const [x0] = range();
      const d = (timeAt(st.A, x) - timeAt(st.A, x0)) - (timeAt(st.B, x) - timeAt(st.B, x0));
      html += `<span>A−B</span><b class="${d > 0 ? "lose" : "gain"}">${sign(d)} s</b><b></b>`;
    }
    box.innerHTML = html;
  }

  // ------------------------------------------------------------ G-G diagram
  function drawGG() {
    const { ctx, W, H } = setupCanvas("#tr-gg");
    ctx.clearRect(0, 0, W, H);
    const cx = W / 2, cy = H / 2, R = Math.min(W, H) / 2 - 12, gmax = 2.5;
    ctx.strokeStyle = "rgba(255,255,255,.12)"; ctx.lineWidth = 1;
    for (const g of [1, 2]) { ctx.beginPath(); ctx.arc(cx, cy, R * g / gmax, 0, Math.PI * 2); ctx.stroke(); }
    ctx.beginPath(); ctx.moveTo(cx - R, cy); ctx.lineTo(cx + R, cy); ctx.moveTo(cx, cy - R); ctx.lineTo(cx, cy + R); ctx.stroke();
    ctx.fillStyle = "rgba(154,163,178,.7)"; ctx.font = "700 9px system-ui, sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText(T("FÉK"), cx, cy - R - 6 + 12); ctx.fillText(T("GÁZ"), cx, cy + R - 6);
    ctx.fillText("1G", cx + R / gmax + 8, cy - 6); ctx.fillText("2G", cx + 2 * R / gmax + 8, cy - 6);
    const [x0, x1] = range();
    for (const [tr, col] of [[st.B, "rgba(124,196,255,.55)"], [st.A, "rgba(255,77,79,.7)"]]) {
      if (!tr || !tr.la) continue;
      ctx.fillStyle = col;
      for (let x = x0; x <= x1; x += tr.bin) {
        const la = val(tr, "la", x), lo = val(tr, "lo", x);
        if (la == null || lo == null) continue;
        ctx.fillRect(cx - la / 100 / gmax * R - 1, cy - lo / 100 / gmax * R - 1, 2.2, 2.2);
      }
    }
  }

  // ------------------------------------------------------------ erintes / eger a gorbeken: kurzor, nagyitas
  // Eger: huzas = kijeloles -> nagyitas; gorgo = nagyitas az eger korul; Shift+gorgo (vagy oldalgorgo) = mozgatas;
  // dupla kattintas = teljes kor. Erintes: egy ujj = kurzor, ket ujj = csippentos nagyitas es mozgatas.
  function setZoom(a, b) {
    const tr = st.A || st.B;
    if (!tr) return;
    const len = L(tr);
    if (b - a >= len * 0.98) { st.zoom = null; }
    else {
      const span = Math.max(30, b - a), mid = (a + b) / 2;
      a = mid - span / 2; b = mid + span / 2;
      const lo = st.zoom && st.zoom.x0 < 0 ? st.zoom.x0 : 0;               // a celvonalon atnyulo kanyar-nagyitas
      const hi = st.zoom && st.zoom.x1 > len ? st.zoom.x1 : len;
      if (a < lo) { b += lo - a; a = lo; }
      if (b > hi) { a -= b - hi; b = hi; }
      st.zoom = { x0: a, x1: b, k: undefined };
    }
    renderChips();
    dirty = true;
  }
  function bindChart() {
    const c = $("#tr-canvas");
    c.style.touchAction = "pan-y";
    const toX = (clientX) => {
      const r = c.getBoundingClientRect();
      const [x0, x1] = range();
      return x0 + (clientX - r.left - st.padL) / (st.W - st.padL - st.padR) * (x1 - x0);
    };
    const set = (e) => {
      if (!st.X || !(st.A || st.B)) return;
      const [x0, x1] = range();
      st.cur = Math.max(x0, Math.min(x1, toX(e.clientX)));
      dirty = true;
    };
    const touches = new Map();
    let drag = null, pinch = null;
    c.addEventListener("pointerdown", (e) => {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      touches.set(e.pointerId, e.clientX);
      if (touches.size === 2) {                   // ket ujj: csippentes
        const [p, q] = [...touches.values()];
        const [x0, x1] = range();
        pinch = { d: Math.max(20, Math.abs(p - q)), m: (p + q) / 2, x0, x1, at: toX((p + q) / 2) };
        drag = null; st.sel = null;
        return;
      }
      if (e.pointerType === "mouse") drag = { from: e.clientX, x: toX(e.clientX) };
      try { c.setPointerCapture(e.pointerId); } catch (err) { /* - */ }
      set(e);
    });
    c.addEventListener("pointermove", (e) => {
      if (touches.has(e.pointerId)) touches.set(e.pointerId, e.clientX);
      if (pinch && touches.size >= 2) {
        const [p, q] = [...touches.values()];
        const d = Math.max(20, Math.abs(p - q)), m = (p + q) / 2;
        const span = (pinch.x1 - pinch.x0) * pinch.d / d;
        const pxW = (st.W - st.padL - st.padR) || 1;
        const r = c.getBoundingClientRect();
        const frac = (m - r.left - st.padL) / pxW;               // a ket ujj kozepe alatti pont helyben marad
        const a = pinch.at - frac * span;
        setZoom(a, a + span);
        return;
      }
      if (drag && Math.abs(e.clientX - drag.from) > 6) {
        const x = toX(e.clientX);
        st.sel = [Math.min(drag.x, x), Math.max(drag.x, x)];
        dirty = true;
      }
      if (touches.has(e.pointerId) || e.pointerType === "mouse") set(e);
    });
    const up = (e) => {
      touches.delete(e.pointerId);
      if (touches.size < 2) pinch = null;
      if (drag && st.sel) {
        const [a, b] = st.sel;
        st.sel = null;
        if (b - a >= 15) setZoom(a, b);
        dirty = true;
      }
      drag = null;
    };
    c.addEventListener("pointerup", up);
    c.addEventListener("pointercancel", up);
    c.addEventListener("wheel", (e) => {
      if (!(st.A || st.B)) return;
      e.preventDefault();
      const [x0, x1] = range(), span = x1 - x0;
      const pan = e.shiftKey ? e.deltaY : e.deltaX;
      if (Math.abs(pan) > Math.abs(e.shiftKey ? 0 : e.deltaY)) {          // mozgatas
        if (st.zoom) setZoom(x0 + pan / ((st.W - st.padL - st.padR) || 1) * span, x1 + pan / ((st.W - st.padL - st.padR) || 1) * span);
        return;
      }
      const k = Math.exp(e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0015));   // gorgetes fel = nagyitas
      const at = toX(e.clientX), f = (at - x0) / span;
      const ns = span * k;
      setZoom(at - f * ns, at - f * ns + ns);
    }, { passive: false });
    c.addEventListener("dblclick", () => { st.zoom = null; st.sel = null; renderChips(); dirty = true; });
  }

  async function reloadRecs() {
    if (App.VIEW) return;
    try { st.recs = (await (await fetch("/api/recs", { cache: "no-store" })).json()).recs || []; } catch (e) { /* - */ }
  }

  App.register({
    init() {
      for (const w of ["a", "b"]) {
        $(`#tr-src-${w}`).addEventListener("change", async (e) => {
          st.src[w] = e.target.value; st.id[w] = w === "a" ? "auto" : "best";
          await loadList(st.src[w]); refresh();
        });
        $(`#tr-lap-${w}`).addEventListener("change", (e) => { st.id[w] = e.target.value; refresh(); });
      }
      if (App.VIEW) $$("#tr-src-a, #tr-src-b").forEach((s) => { s.disabled = true; });
      bindChart();
      new ResizeObserver(() => { if (visible) dirty = true; }).observe($("#tr-canvas"));
    },
    async onShow(tab) {
      visible = tab === "tr";
      if (!visible) return;
      await reloadRecs();
      await loadList("live");
      await refresh();
      renderChips();
    },
    async onTrace() {                 // uj kor ert veget: a lista frissul, az "automatikus" valasztas kovet
      if (!visible) { delete st.lists.live; return; }
      await loadList("live");
      refresh();
    },
    onCorners() { if (visible) { renderChips(); dirty = true; } },
    onTrack() { dirty = true; },
    frame() {
      if (!visible || !dirty) return;
      dirty = false;
      drawChart(); drawMap(); drawGG(); renderReadout(); renderHabits(); renderChips();
    },
  });
})();
