"use strict";
// Gumi & palya ful: 4 kerek homerseklet/nyomas/kopas/fek, idojaras, motor, serules.

App.register({
  NAMES: ["BAL ELSŐ", "JOBB ELSŐ", "BAL HÁTSÓ", "JOBB HÁTSÓ"].map((x) => T(x)),
  cards: [],
  live: false,

  init() {
    for (let i = 0; i < 4; i++) {
      const box = $("#t-" + i);
      const surf = el("div", "tsurf");
      const cells = [el("div"), el("div"), el("div")];
      surf.append(...cells);
      const stat = (lbl) => { const d = el("div"); const b = el("b", "", "–"); d.append(el("span", "lbl", lbl), b); return [d, b]; };
      const [d1, carc] = stat(T("KARKASZ"));
      const [d2, press] = stat(T("NYOMÁS"));
      const [d3, wear] = stat(T("MARADT"));
      const stats = el("div", "tstats");
      stats.append(d1, d2, d3);
      const brake = el("div", "tbrake");
      const bar = el("div", "bar"); const bi = el("i"); bar.append(bi);
      const bt = el("b", "", "–");
      brake.append(el("span", "lbl", T("FÉK")), bar, bt);
      const head = el("div", "tname");
      const wpl = el("span", "lbl", "");
      head.append(el("span", "lbl", this.NAMES[i]), wpl);
      box.append(head, surf, stats, brake);
      this.cards.push({ cells, carc, press, wear, bi, bt, wpl });
    }
  },

  onLive(on) { this.live = on; if (!on) $("#t-cold").classList.remove("show"); },

  tempColor(t, opt) {
    const d = t - (opt || 85);
    let h;
    if (d <= -25) h = 215;
    else if (d < 0) h = 130 + (-d / 25) * 85;
    else if (d < 20) h = 130 - (d / 20) * 130;
    else h = 0;
    const l = d < -25 ? 58 : 60;
    return `hsl(${h.toFixed(0)}, 80%, ${l}%)`;
  },
  brakeColor(t) {
    if (t < 200) return "#5aa9ff";
    if (t < 750) return "#36d07a";
    if (t < 900) return "#ffd84d";
    return "#ff4d4f";
  },

  forecast(ws, s) {
    const box = $("#t-fc");
    const has = (x) => x != null && isFinite(x);
    const rows = [["", ["BE", "JE", "BH", "JH"].map((x) => T(x)), true], [T("most"), ws.map((w) => w.wear)]];
    const at = (laps) => ws.map((w) => (w.wpl ? w.wear - w.wpl * laps : null));
    if (has(s.limitLaps)) rows.push([T("kiállásig ({n} kör)", { n: s.limitLaps.toFixed(0) }), at(s.limitLaps)]);
    if (has(s.lapsToGo)) rows.push([T("célig ({n} kör)", { n: s.lapsToGo.toFixed(0) }), at(s.lapsToGo)]);
    if (has(s.stintLaps)) rows.push([T("teljes stint ({n} kör)", { n: s.stintLaps.toFixed(0) }), ws.map((w) => (w.wpl ? 100 - w.wpl * s.stintLaps : null))]);
    const cells = [];
    for (const [name, vals, head] of rows) {
      cells.push(el("span", "lbl rl", name));
      for (const v of vals) {
        if (head) { cells.push(el("span", "lbl", v)); continue; }
        const b = el("b", "", v == null ? "–" : Math.max(0, v).toFixed(0));
        if (v != null) b.style.color = v < 40 ? "#ff8a8b" : v < 65 ? "#ffd84d" : "";
        cells.push(b);
      }
    }
    if (rows.length < 3) cells.push(el("span", "lbl hint rl", T("egy tiszta kör után számol")));
    box.replaceChildren(...cells);
  },

  onSlow(m) {
    const ws = m.wheels || [];
    let cold = false;
    ws.forEach((w, i) => {
      const c = this.cards[i];
      if (!c) return;
      const opt = w.opt > 20 ? w.opt : 85;
      w.surf.forEach((t, k) => {
        c.cells[k].textContent = Math.round(t);
        c.cells[k].style.background = this.tempColor(t, opt);
      });
      c.carc.textContent = Math.round(w.carcass) + "°";
      c.carc.style.color = w.carcass < opt - 18 ? "#7fb8ff" : w.carcass > opt + 15 ? "#ff8a8b" : "";
      c.press.textContent = Fmt.num(w.press, 1);
      c.wear.textContent = Fmt.num(w.wear, 1) + "%";
      c.wear.style.color = w.wear < 40 ? "#ff8a8b" : w.wear < 65 ? "#ffd84d" : "";
      c.wpl.textContent = w.wpl != null ? T("−{x}%/kör", { x: w.wpl.toFixed(2) }) : "";
      c.bi.style.width = Math.min(100, Math.max(0, w.brake / 1000 * 100)) + "%";
      c.bi.style.background = this.brakeColor(w.brake);
      c.bt.textContent = Math.round(w.brake) + "°C";
      if (w.carcass < opt - 18) cold = true;
    });
    $("#t-cold").classList.toggle("show", cold && this.live);
    const cmp = (m.cmp || []).filter(Boolean);
    $("#t-cmp").textContent = T("GUMIK") + (cmp.length ? " · " + [...new Set(cmp)].join(" / ") : "");

    const w = m.weather || {};
    const kv = (box, items) => box.replaceChildren(...items.map(([l, v, warn]) => {
      const d = el("div"); d.append(el("span", "lbl", l), el("b", warn ? "warn" : "", v)); return d;
    }));
    kv($("#t-weather"), [[T("LEVEGŐ"), Fmt.num(w.air, 1) + " °C"], [T("PÁLYA"), Fmt.num(w.track, 1) + " °C"],
      [T("ESŐ"), (w.rain ?? "–") + " %", w.rain > 0], [T("FELHŐZET"), (w.cloud ?? "–") + " %"]]);
    const rng = $("#t-wet-rng");
    rng.style.left = (w.wetMin || 0) + "%";
    rng.style.width = Math.max(1, (w.wetMax || 0) - (w.wetMin || 0)) + "%";
    $("#t-wet-avg").style.left = (w.wetAvg || 0) + "%";

    this.forecast(ws, m.strat || {});

    const e = m.engine || {};
    kv($("#t-engine"), [[T("VÍZ"), Fmt.num(e.water, 0) + " °C", e.overheat], [T("OLAJ"), Fmt.num(e.oil, 0) + " °C", e.overheat],
      [T("BOXKIÁLLÁS"), String(m.stops ?? 0)], [T("TÚLMELEGEDÉS"), T(e.overheat ? "IGEN" : "NINCS"), e.overheat]]);
    const dents = (e.dents || []).map((d, i) => [d, i]).filter(([d]) => d > 0);
    $("#t-dents").replaceChildren(...(dents.length
      ? dents.map(([d, i]) => el("span", "d" + Math.min(2, d), T("sérülés {i}. zóna: {d}", { i: i + 1, d: T(d >= 2 ? "súlyos" : "enyhe") })))
      : [el("span", "", T("nincs sérülés"))]));
  },
});
