"use strict";
// Verseny ful: delta, koridok, szektorok, helyezes, idokulonbsegek, relativ, elektronika.

App.register({
  ELEC: [
    ["bb", "BB", T("elöl %")], ["tc", "TC", ""], ["slip", "TC SLIP", ""], ["cut", "TC CUT", ""],
    ["abs", "ABS", ""], ["map", T("MOTOR MAP"), ""], ["mig", T("MIGRÁCIÓ"), ""], ["arbF", T("STAB ELÖL"), ""], ["arbR", T("STAB HÁTUL"), ""],
  ],
  elec: {},
  prevElec: {},

  init() {
    const box = $("#r-elec");
    for (const [k, name] of this.ELEC) {
      const d = el("div", "el" + (k === "bb" ? " bbel" : ""));
      const b = el("b", "", "–");
      const s = el("small", "", "");
      d.append(el("span", "lbl", name), b, s);
      box.append(d);
      this.elec[k] = { d, b, s };
    }
  },

  onFast(m) {
    const d = $("#r-delta");
    const v = m.delta;
    d.textContent = Fmt.signed(v);
    d.classList.toggle("faster", v < -0.005);
    d.classList.toggle("slower", v > 0.005);
    const bar = $("#r-delta-bar");
    const w = Math.min(50, Math.abs(v) / 1.0 * 50);
    bar.style.width = w + "%";
    bar.style.left = v < 0 ? 50 - w + "%" : "50%";
    bar.style.background = v < 0 ? "#36d07a" : "#ff4d4f";
    $("#r-cur").textContent = Fmt.lap(m.lapT);
    this.elec.tc && this.elec.tc.d.classList.toggle("active", !!m.tcOn);
    this.elec.abs && this.elec.abs.d.classList.toggle("active", !!m.absOn);
  },

  onSlow(m) {
    $("#r-lapno").textContent = T("KÖR {n}", { n: m.lap });
    $("#r-last").textContent = Fmt.lap(m.lastLap);
    $("#r-best").textContent = Fmt.lap(m.bestLap);
    this.sectors(m.sectors);
    // helyezes
    $("#r-clspos").textContent = "P" + m.clsPos;
    $("#r-clsof").textContent = `/ ${m.clsCount} ${m.clsTag}`;
    $("#r-pos").textContent = "P" + m.pos;
    const st = m.strat || {};
    if (st.timeLeft != null) { $("#r-left-lbl").textContent = T("HÁTRA (IDŐ)"); $("#r-left").textContent = Fmt.clock(st.timeLeft); }
    else if (st.lapsToGo != null) { $("#r-left-lbl").textContent = T("HÁTRA (KÖR)"); $("#r-left").textContent = Math.ceil(st.lapsToGo); }
    else { $("#r-left").textContent = "–"; }
    $("#r-gap-a").textContent = m.pos > 1 && m.gapAhead > 0 ? Fmt.sec(m.gapAhead, 1) : "–";
    $("#r-gap-b").textContent = m.gapBehind > 0 ? Fmt.sec(m.gapBehind, 1) : "–";
    this.trend($("#r-trend-a"), m.gapTrend && m.gapTrend[0], true);
    this.trend($("#r-trend-b"), m.gapTrend && m.gapTrend[1], false);
    this.trackLimits(m.tl, m.penalties);
    this.relative(m);
    // elektronika
    const e = m.elec || {};
    for (const [k] of this.ELEC) {
      const x = this.elec[k];
      if (k === "bb") {
        x.b.textContent = e.bb > 0 && e.bb < 100 ? e.bb.toFixed(1) : "–";
        x.s.textContent = T("elöl %");
      } else {
        const [val, max] = e[k] || [0, 0];
        x.b.textContent = max > 0 ? val : "–";
        x.s.textContent = max > 0 ? "/ " + max : "";
      }
      const key = JSON.stringify(e[k]);
      if (this.prevElec[k] !== undefined && this.prevElec[k] !== key) {
        x.d.classList.remove("flash"); void x.d.offsetWidth; x.d.classList.add("flash");
      }
      this.prevElec[k] = key;
    }
  },

  trend(node, v, ahead) {
    if (v == null || !isFinite(v) || Math.abs(v) < 0.05) { node.textContent = ""; node.className = ""; return; }
    // elotted: csokkeno kulonbseg = jo; mogotted: novekvo = jo
    const good = ahead ? v < 0 : v > 0;
    const word = T(ahead ? (v < 0 ? "közelítesz" : "távolodik") : (v > 0 ? "lehagyod" : "közelít"));
    node.textContent = T("{v} mp/kör · {word}", { v: Fmt.signed(v, 1), word });
    node.className = good ? "up" : "down";
  },

  sectors(s) {
    if (!s) return;
    const boxes = $$("#r-sectors .sec");
    const color = (v, i) => {
      if (v == null) return "";
      if (s.cls[i] != null && v <= s.cls[i] + 0.0005) return "purple";
      if (s.best[i] != null && v <= s.best[i] + 0.0005) return "green";
      return "yellow";
    };
    boxes.forEach((box, i) => {
      const cur = i < 2 ? s.cur[i] : null;
      const live = s.curSector === i + 1;
      const v = cur != null ? cur : (live ? null : s.last[i]);
      $("b", box).textContent = v != null ? Fmt.sec(v, 2) : (live ? "…" : "–");
      $("small", box).textContent = s.best[i] != null ? T("legjobb {t}", { t: Fmt.sec(s.best[i], 2) }) : "–";
      box.className = "sec " + (cur != null ? color(cur, i) : (v != null ? color(v, i) : "")) + (live ? " live" : "");
      box.style.opacity = cur == null && !live && v != null ? ".75" : "1";
    });
  },

  trackLimits(tl, pen) {
    const box = $("#r-tl");
    const n = Math.max(0, Math.round((tl && tl.perPenalty) || 0));
    const pts = (tl && tl.points) || 0;
    if (box.childElementCount !== n) box.replaceChildren(...Array.from({ length: n }, () => el("i")));
    $$("i", box).forEach((p, i) => {
      p.className = pts >= i + 1 ? "on" : pts > i ? "half" : "";
    });
    $("#r-pen").textContent = n ? T("{p} / {n} pont", { p: Fmt.num(pts, pts % 1 ? 1 : 0), n }) : (pts ? T("{p} pont", { p: Fmt.num(pts, 1) }) : "");
    if (pen > 0) $("#r-pen").textContent += T(" · {n} büntetés", { n: pen });
  },

  relative(m) {
    const box = $("#r-rel");
    const row = (r, me) => {
      const d = el("div", "rel-row" + (me ? " me" : "") + (r.pit ? " pit" : "") +
        (r.lapdiff > 0 ? " lapping" : r.lapdiff < 0 ? " lapped" : ""));
      d.append(el("span", "p", "P" + r.place), el("span", "ctag " + (["HY", "P2", "P3", "GTE", "GT3"].includes(r.cls) ? r.cls : "x"), r.cls),
        el("span", "n", (r.pit ? T("BOX · ") : "") + r.name + (r.lapdiff ? ` (${r.lapdiff > 0 ? "+" : ""}${r.lapdiff})` : "")),
        el("span", "g", me ? "" : Fmt.signed(r.gap, 1)));
      return d;
    };
    const rows = [...m.ahead.slice().reverse().map((r) => row(r)),
      row({ place: m.pos, cls: m.clsTag, name: T("TE"), gap: 0, lapdiff: 0 }, true),
      ...m.behind.map((r) => row(r))];
    box.replaceChildren(...rows);
  },
});
