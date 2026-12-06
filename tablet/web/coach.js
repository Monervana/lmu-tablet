"use strict";
// Elo edzo a Verseny fulon: a kovetkezo kanyar elott tipp (az elozo korod abban a kanyarban vs a legjobb
// korod), a kanyar utan azonnali visszajelzes (± ido, ok), a kor vegen a legnagyobb vesztesegek.
// Forras: a "corners" uzenet (kanyaronkent ref / last / cur) es a sajat auto helye (tel.bin).

(() => {
  let data = null;                  // utolso "corners" uzenet
  let on = true;
  let flash = null;                 // {until, cls, html} - kanyar utani visszajelzes / kor-osszegzes
  let seenCur = new Map();          // kanyar -> az aktualis korben mar kijelzett eredmeny (dt)
  let lastLapTime = undefined;
  let lastHtml = "";

  const K = (k) => T("K") + k;
  const sgn = (d, dig = 2) => (d > 0 ? "+" : d < 0 ? "−" : "±") + Math.abs(d).toFixed(dig);
  const L = () => (data && data.bin && App.trackData ? App.trackData.n * data.bin : null);
  const ahead = (from, x, len) => ((x - from) % len + len) % len;     // mennyivel van x a from utan

  // ------------------------------------------------------------ szovegek
  function tip(c) {
    const r = c.ref, m = c.last;
    if (!r) return null;
    const tgt = T("fékpont {b} m · csúcs {v} km/h", { b: r.brake ?? "–", v: r.vmin ?? "–" });
    if (!m || m.dt == null) return { cls: "", head: T("Cél"), txt: tgt };
    if (m.dt <= 0.04) return { cls: "good", head: "✓", txt: T("Legutóbb jó volt – ugyanígy: {t}", { t: tgt }) };
    const later = r.brake != null && m.brake != null ? r.brake - m.brake : 0;     // + = kesobb fekeztel
    const dv = r.vmin != null && m.vmin != null ? m.vmin - r.vmin : 0;
    const thr = r.full != null && m.full != null ? m.full - r.full : 0;
    let txt;
    if (later <= -5) txt = T("Fékezz később: {b} m-rel a csúcs előtt (legutóbb {l} m)", { b: r.brake, l: m.brake });
    else if (dv <= -3 && later >= 5) txt = T("Fékezz {n} m-rel korábban – túlfékezted, lassú lett a csúcs", { n: later });
    else if (dv <= -3) txt = T("Vigyél több sebességet a csúcsra: {v} km/h (legutóbb {l})", { v: r.vmin, l: m.vmin });
    else if (thr >= 10) txt = r.full >= 0
      ? T("Adj hamarabb teljes gázt: {f} m-rel a csúcs után (legutóbb {l} m)", { f: r.full, l: m.full })
      : T("Adj hamarabb teljes gázt: már {f} m-rel a csúcs előtt (legutóbb {l} m)", { f: -r.full, l: m.full });
    else txt = T("A kijáraton veszítettél – nyitottabb ív, korábbi gáz");
    return { cls: m.dt >= 0.15 ? "bad" : "warn", head: sgn(m.dt), txt };
  }
  function resultText(c, m) {
    const r = c.ref;
    if (m.dt <= -0.03) return T("gyorsabb, mint a legjobb!");
    if (m.dt <= 0.04) return T("mint a legjobb");
    const later = r && r.brake != null && m.brake != null ? r.brake - m.brake : 0;
    const dv = r && r.vmin != null && m.vmin != null ? m.vmin - r.vmin : 0;
    const thr = r && r.full != null && m.full != null ? m.full - r.full : 0;
    if (later <= -5) return T("{n} m-rel korábban fékeztél", { n: -later });
    if (dv <= -3) return T("{v} km/h-val lassabb csúcs", { v: -dv });
    if (thr >= 10) return T("{n} m-rel később teljes gáz", { n: thr });
    return T("lassabb kijárat");
  }

  // ------------------------------------------------------------ esemenyek
  function onCorners(m) {
    const prevLap = lastLapTime;
    data = m;
    if (!m.corners || !m.ref) return;
    // kor vege: osszegzes a legnagyobb vesztesegekkel
    if (m.lastTime !== prevLap && prevLap !== undefined && m.lastTime != null) {
      seenCur.clear();
      const losses = m.corners.filter((c) => c.last && c.last.dt != null && c.last.dt > 0.04)
        .sort((a, b) => b.last.dt - a.last.dt).slice(0, 2);
      const total = m.refTime != null ? m.lastTime - m.refTime : null;
      let html = `<b>${T("Kör")} ${total != null ? sgn(total, 3) : ""}</b>`;
      if (m.lastIsBest) html = `<b>★ ${T("Új legjobb kör!")}</b>`;
      else if (losses.length) html += " · " + T("legtöbbet itt veszítetted:") + " " + losses.map((c) => `<b>${K(c.k)} ${sgn(c.last.dt)}</b>`).join(", ");
      flash = { lap: true, until: performance.now() + 8000, cls: m.lastIsBest ? "good" : total > 0.3 ? "bad" : "", html };
    }
    const first = prevLap === undefined;
    lastLapTime = m.lastTime;
    // kanyar vege ebben a korben: azonnali visszajelzes
    for (const c of m.corners) {
      const cur = c.cur;
      if (!cur || cur.dt == null || seenCur.has(c.k)) continue;
      seenCur.set(c.k, cur.dt);
      if (first) continue;                       // a csatlakozaskor mar kesz kanyarokat nem jelezzuk
      if (flash && flash.lap && performance.now() < flash.until) continue;
      flash = { until: performance.now() + 3500, cls: cur.dt > 0.04 ? (cur.dt >= 0.15 ? "bad" : "warn") : "good",
        html: `<b>${K(c.k)} ${sgn(cur.dt)}</b> · ${resultText(c, cur)}` };
    }
  }

  function render(x) {
    const box = $("#r-coach");
    if (!box) return;
    let cls = "", html;
    const now = performance.now();
    const len = L();
    if (!on) { html = `<span class="muted">${T("Edző kikapcsolva – koppints a bekapcsoláshoz")}</span>`; }
    else if (!data || !data.ref || !data.corners || !data.corners.length) {
      html = `<span class="muted">${T("Az edző egy érvényes, teljes kör után indul.")}</span>`;
    } else {
      // a kovetkezo kanyar: a fekezes elotti egyenestol (max. 350 m) a csucspont utan 30 m-ig
      let best = null;
      const cs = data.corners;
      if (x != null && len) cs.forEach((c, i) => {
        const d = ahead(x, c.apex, len);           // ennyi meter a csucsig
        // tipp-ablak: a zona eleje / fekpont + 150 m / legalabb 200 m, de csak az elozo csucs + 30 m utan
        const prev = cs[(i - 1 + cs.length) % cs.length];
        const gap = cs.length > 1 ? ahead(prev.apex, c.apex, len) - 30 : len;
        const pre = Math.min(gap, Math.max(ahead(c.from, c.apex, len), ((c.ref && c.ref.brake) || 0) + 150, 200), 450);
        if ((d <= pre || len - d <= 30) && (!best || d < best.d)) best = { c, d };
      });
      // a visszajelzes addig latszik, amig nem kozeledik a kovetkezo fekpont (~150 m-rel elotte valt)
      const urgent = best && best.d <= ((best.c.ref && best.c.ref.brake) || 100) + 150 && best.d < len - 30;
      if (urgent) flash = null;                  // a tipp utan mar nem jon vissza a regi visszajelzes
      if (flash && now < flash.until) { cls = flash.cls; html = flash.html; }
      else if (best) {
        const t = tip(best.c);
        if (t) { cls = t.cls; html = `<span class="ck">${K(best.c.k)}</span><b>${t.head}</b> ${t.txt}`; }
      }
      if (!html && x != null && len) {
        const nxt = data.corners.map((c) => ({ c, d: ahead(x, c.apex, len) })).sort((a, b) => a.d - b.d)[0];
        html = nxt ? `<span class="muted">${T("Következő")}: ${K(nxt.c.k)} · ${Math.round(nxt.d)} m</span>` : "";
      }
    }
    html = html || "";
    if (html + cls !== lastHtml) {
      lastHtml = html + cls;
      box.className = "coach " + cls;
      box.innerHTML = `<span class="lbl">${T("EDZŐ")}</span><div class="coach-msg">${html}</div>`;
    }
  }

  let lastX = null;
  App.register({
    init() {
      try { on = localStorage.getItem("coach") !== "0"; } catch (e) { /* - */ }
      const box = $("#r-coach");
      if (box) box.addEventListener("click", () => {
        on = !on;
        try { localStorage.setItem("coach", on ? "1" : "0"); } catch (e) { /* - */ }
        lastHtml = ""; render(lastX);
      });
      render(null);
    },
    onCorners(m) { onCorners(m); render(lastX); },
    onFast(m) {
      if (m.bin == null || !data || !data.bin) return;
      lastX = m.bin * data.bin;
    },
    onLive(live) { if (!live) { flash = null; seenCur.clear(); } },
    frame(now) {
      if (App.tab !== "race") return;
      if (now - (this._t || 0) < 150) return;
      this._t = now;
      render(lastX);
    },
  });
})();
