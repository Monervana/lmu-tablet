"use strict";
// Kozos resz: kapcsolat, fulek, lapozas, figyelmezteto savok, segedfuggvenyek.

const $ = (s, root) => (root || document).querySelector(s);
const $$ = (s, root) => Array.from((root || document).querySelectorAll(s));
const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

const Fmt = {
  lap(s) {
    if (s == null || !isFinite(s) || s <= 0) return "–:–";
    const m = Math.floor(s / 60);
    const r = s - m * 60;
    return m > 0 ? `${m}:${r.toFixed(2).padStart(5, "0")}` : r.toFixed(2);
  },
  sec(s, d = 2) { return s == null || !isFinite(s) ? "–" : s.toFixed(d); },
  signed(s, d = 2) { return s == null || !isFinite(s) ? "–" : (s > 0 ? "+" : s < 0 ? "−" : "±") + Math.abs(s).toFixed(d); },
  clock(s) {
    if (s == null || !isFinite(s) || s < 0) return "–";
    s = Math.floor(s);
    const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, r = s % 60;
    return h ? `${h}:${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}` : `${m}:${String(r).padStart(2, "0")}`;
  },
  num(v, d = 1) { return v == null || !isFinite(v) ? "–" : v.toFixed(d); },
};

const App = {
  DEMO: /[?&]demo\b/.test(location.search),
  VIEW: /^\/v\//.test(location.pathname),   // tavoli nezo (Cloudflare link): csak olvasas
  REC: new URLSearchParams(location.search).get("rec"),   // felvetel visszajatszasa
  pb: { t: 0, speed: 1, paused: false },                   // a visszajatszas allapota
  modules: [],
  live: false,
  slow: null,
  tab: "race",

  register(m) { this.modules.push(m); },

  start() {
    if (this.VIEW || this.REC) {   // nezok / visszajatszas: a Gombok ful ki sem kerul
      $('#tabs button[data-tab="buttons"]').remove();
      $('.page[data-page="buttons"]').remove();
      document.title = this.REC ? T("LMU visszajátszás") : T("LMU élő – néző");
    }
    try { this.tab = localStorage.getItem("tab") || "race"; } catch (e) { /* - */ }
    $$("#tabs button").forEach((b) => b.addEventListener("click", () => this.show(b.dataset.tab)));
    this.show(this.tab, true);
    this.swipe();
    $("#btn-fs").addEventListener("click", () => this.fullscreen());
    this.modules.forEach((m) => m.init && m.init());
    this.connect();
    Ebren.init();
    const loop = (now) => {
      requestAnimationFrame(loop);              // egy modul hibaja ne allitsa le a tobbi rajzolasat
      if (now - (this._fitT || 0) > 500) { this._fitT = now; try { this.fit(); } catch (e) { /* - */ } }
      for (const m of this.modules) {
        if (!m.frame) continue;
        try { m.frame(now); } catch (e) { if (!m._err) { m._err = 1; console.error(e); } }
      }
    };
    requestAnimationFrame(loop);
  },

  // --- fulek
  show(tab, instant) {
    if (!$(`.page[data-page="${tab}"]`)) tab = "race";
    this.tab = tab;
    try { localStorage.setItem("tab", tab); } catch (e) { /* - */ }
    $$("#tabs button").forEach((b) => b.classList.toggle("on", b.dataset.tab === tab));
    $$(".page").forEach((p) => p.classList.toggle("on", p.dataset.page === tab));
    const btn = $(`#tabs button[data-tab="${tab}"]`);
    if (btn && !instant) btn.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "smooth" });
    this.modules.forEach((m) => m.onShow && m.onShow(tab));
  },
  swipe() {
    const tabs = $$("#tabs button").map((b) => b.dataset.tab);
    let x0 = null, y0 = 0, t0 = 0;
    const pages = $("#pages");
    pages.addEventListener("touchstart", (e) => {
      if (e.touches.length !== 1 || e.target.closest("canvas, .log-wrap, select, .tbtn")) { x0 = null; return; }
      x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; t0 = Date.now();
    }, { passive: true });
    pages.addEventListener("touchend", (e) => {
      if (x0 == null) return;
      const dx = e.changedTouches[0].clientX - x0, dy = e.changedTouches[0].clientY - y0;
      x0 = null;
      if (Math.abs(dx) < 70 || Math.abs(dy) > Math.abs(dx) * 0.6 || Date.now() - t0 > 600) return;
      const i = tabs.indexOf(this.tab) + (dx < 0 ? 1 : -1);
      if (i >= 0 && i < tabs.length) this.show(tabs[i]);
    }, { passive: true });
  },

  // --- kapcsolat
  connect() {
    if (this.VIEW) { this.poll(); return; }
    if (this.REC) { this.playback(); return; }
    const es = new EventSource(this.DEMO ? "/stream?demo" : "/stream");
    es.onmessage = (e) => {
      let m;
      try { m = JSON.parse(e.data); } catch (err) { return; }
      this.handle(m);
    };
    es.onerror = () => { this.setStatus(T("nincs kapcsolat a PC-vel"), "bad"); this.setLive(false); };
  },
  // felvetel visszajatszasa: ugraskor / sebesseg- es szunetvaltaskor uj kapcsolat a megadott ponttol
  playback() {
    if (this.es) this.es.close();
    const p = this.pb;
    const url = `/stream?rec=${encodeURIComponent(this.REC)}&t=${p.t.toFixed(2)}&speed=${p.speed}${p.paused ? "&paused=1" : ""}`;
    if (this.pb.pos == null) this.setStatus(T("felvétel betöltése…"), "warn");
    const es = this.es = new EventSource(url);
    es.onmessage = (e) => {
      let m;
      try { m = JSON.parse(e.data); } catch (err) { return; }
      this.handle(m);
    };
    es.onerror = () => {               // ne induljon ujra a regi ponttol: a mostani helyrol folytatjuk
      es.close();
      if (this.es !== es) return;
      this.setStatus(T("nincs kapcsolat a PC-vel"), "bad");
      setTimeout(() => { if (this.es === es) this.playback(); }, 1500);
    };
  },
  pbSet(change) {
    Object.assign(this.pb, change);
    if ("t" in change) this.setLive(false);       // ugras: a terkep nyomvonalai ne huzodjanak at
    this.playback();
  },
  // tavoli nezo: lekerdezes ~10/s (a Cloudflare gyors alagut nem engedi az SSE-t)
  async poll() {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    let since = 0, fails = 0;
    for (;;) {
      const t0 = performance.now();
      try {
        const r = await fetch(`api/snap?since=${since}`, { cache: "no-store" });
        if (!r.ok) throw new Error(String(r.status));
        const j = await r.json();
        since = j.seq;
        for (const m of j.msgs) this.handle(m);
        fails = 0;
      } catch (e) {
        if (++fails >= 3) { this.setStatus(T("nincs kapcsolat"), "bad"); this.setLive(false); }
        await sleep(1000);
        continue;
      }
      await sleep(Math.max(0, 100 - (performance.now() - t0)));
    }
  },

  handle(m) {
    if (m.t === "rec") {
      if (m.pos != null) this.pb.pos = m.pos;
      this.modules.forEach((x) => x.onRec && x.onRec(m));
      return;
    }
    if (m.t === "state" && this.REC) { this.setStatus(T("▶ VISSZAJÁTSZÁS"), "warn"); this.setLive(m.s === "live"); return; }
    if (m.t === "state") {
      const map = { live: [T("élő"), "ok"], pause: [T("szünet"), "warn"], off: [T("nem fut"), "bad"], ended: [T("session vége"), "warn"] };
      const [txt, cls] = map[m.s] || map.off;
      this.setStatus(this.DEMO ? "DEMO" : txt, this.DEMO ? "warn" : cls);
      this.setLive(m.s === "live");
      this.modules.forEach((x) => x.onState && x.onState(m));
      return;
    }
    if (m.t === "tel") {
      if (!this.live) {
        this.setStatus(this.REC ? T("▶ VISSZAJÁTSZÁS") : this.DEMO ? "DEMO" : T("élő"), this.DEMO || this.REC ? "warn" : "ok");
        this.setLive(true);
      }
      this.modules.forEach((x) => x.onFast && x.onFast(m));
      return;
    }
    if (m.t === "slow") {
      this.slow = m;
      const s = [m.car, m.track].filter(Boolean).join(" · ");
      if ($("#session").textContent !== s) $("#session").textContent = s;
      this.banners(m);
      this.modules.forEach((x) => x.onSlow && x.onSlow(m));
      return;
    }
    if (m.t === "laps") { this.modules.forEach((x) => x.onLaps && x.onLaps(m)); return; }
    if (m.t === "track") { this.modules.forEach((x) => x.onTrack && x.onTrack(m)); return; }
    if (m.t === "surf") { this.surf = m; this.modules.forEach((x) => x.onSurf && x.onSurf(m)); return; }
    if (m.t === "trace") { this.modules.forEach((x) => x.onTrace && x.onTrace(m)); return; }
    if (m.t === "corners") { this.corners = m; this.modules.forEach((x) => x.onCorners && x.onCorners(m)); return; }
    if (m.t === "speed") { this.speed = m; this.modules.forEach((x) => x.onSpeed && x.onSpeed(m)); return; }
  },
  setStatus(text, cls) {
    const p = $("#status");
    p.textContent = this.REC ? text : (this.VIEW ? T("NÉZŐ · ") : "LMU: ") + text;
    p.className = "pill" + (cls ? " " + cls : "");
  },
  setLive(on) {
    this.live = on;
    this.modules.forEach((m) => m.onLive && m.onLive(on));
    if (!on) $("#banners").replaceChildren();
  },

  // --- figyelmezteto savok (minden fulon latszanak)
  banners(m) {
    const out = [];
    const f = m.flags || {};
    if (f.fcy) out.push(["fcy", "SAFETY CAR / FCY", T("teljes pálya sárga")]);
    const sy = (f.sectorYellow || []).map((y, i) => (y ? "S" + (i + 1) : null)).filter(Boolean);
    if (!f.fcy && sy.length) out.push(["yellow", T("SÁRGA ZÁSZLÓ"), sy.join(" · ")]);
    if (f.blue) out.push(["blue", T("KÉK ZÁSZLÓ"), T("engedd el a lekörözőt")]);
    for (const a of m.alerts || []) {
      out.push([a.gap < 2 ? "class close" : "class", T("{cls} JÖN MÖGÖTTED", { cls: a.cls }), T("{gap} mp · {name}", { gap: a.gap.toFixed(1), name: a.name })]);
    }
    if (f.pitState === 1) out.push(["pit", T("BOX KÉRVE"), T("a következő körben kiállás")]);
    const box = $("#banners");
    const key = JSON.stringify(out);
    if (box.dataset.key === key) return;
    box.dataset.key = key;
    box.replaceChildren(...out.map(([cls, big, small]) => {
      const d = el("div", "banner " + cls, big);
      if (small) d.append(el("small", "", small));
      return d;
    }));
  },

  // Nagy szamok / feliratok automatikus kicsinyitese, ha nem fernek el a helyukon (pl. hosszu
  // nev, angol felirat, keskeny kepernyo). Mindig az eredeti meretbol indul, igy vissza is no.
  FIT_SEL: ".glass b, .glass .delta, .verdict, .banner",
  fit() {
    const page = $(".page.on");
    const els = [...(page ? page.querySelectorAll(this.FIT_SEL) : []), ...$$("#banners .banner")];
    for (const e of els) {
      if (!e.offsetParent || e.closest("canvas, td, .an-row, .tagx")) continue;
      e.style.fontSize = "";
      const cs = getComputedStyle(e);
      const base = parseFloat(cs.fontSize);
      if (!(base >= 13)) continue;
      let need, avail;
      if (cs.display === "inline") {
        const p = e.parentElement, pr = p.getBoundingClientRect(), r = e.getBoundingClientRect(), ps = getComputedStyle(p);
        const right = pr.right - parseFloat(ps.paddingRight), left = pr.left + parseFloat(ps.paddingLeft);
        const over = Math.max(r.right - right, left - r.left);
        if (over <= 1) continue;
        need = r.width; avail = r.width - over;
      } else {
        need = e.scrollWidth; avail = e.clientWidth;
        if (need <= avail + 1 || avail <= 0) continue;
      }
      e.style.fontSize = Math.max(base * 0.45, base * (avail / need) * 0.97).toFixed(1) + "px";
    }
  },

  toast(text, ms = 2200) {
    const t = $("#toast");
    t.textContent = text;
    t.classList.add("show");
    clearTimeout(this._toast);
    this._toast = setTimeout(() => t.classList.remove("show"), ms);
  },
  fullscreen() {
    const d = document, de = d.documentElement;
    if (d.fullscreenElement || d.webkitFullscreenElement) {
      (d.exitFullscreen || d.webkitExitFullscreen).call(d);
      Ebren.stop();
    } else {
      (de.requestFullscreen || de.webkitRequestFullscreen)?.call(de);
      // meg a koppintas pillanataban, hogy a video elindulhasson
      Ebren.start().then((mode) => this.toast(
        mode === "lock" ? T("Képernyő ébren tartva (rendszer szinten)")
          : mode === "video" ? T("Csak videós ébren tartás – akkuról lezárhat. Kapcsold be a Chrome flaget (lásd útmutató).")
            : T("Az ébren tartás nem indult el"), mode === "lock" ? 2500 : 6000));
    }
  },
};
