"use strict";
// Strategia ful: uzemanyag, Virtual Energy, celig szukseges mennyiseg, boxkiallas.

App.register({
  onSlow(m) {
    const s = m.strat;
    if (!s) return;
    const has = (v) => v != null && isFinite(v);
    // --- keszletek
    $("#s-fuel-v").textContent = Fmt.num(s.fuel, 1);
    $("#s-fuel-bar").style.width = (s.fuelCap > 0 ? Math.min(100, s.fuel / s.fuelCap * 100) : 0) + "%";
    this.marker($("#s-fuel-need"), has(s.fuelNeed) && s.fuelCap > 0 ? s.fuelNeed / s.fuelCap : null);
    $("#s-fpl").textContent = has(s.fpl) ? s.fpl.toFixed(2) + " L" : "–";
    $("#s-flaps").textContent = has(s.fuelLaps) ? T("{n} kör", { n: s.fuelLaps.toFixed(1) }) : "–";
    $("#s-fneed").textContent = has(s.fuelNeed) ? s.fuelNeed.toFixed(1) + " L" : "–";
    $("#s-fuel-src").textContent = s.estimated ? T("becslés a mostani körből") : (s.clean ? T("{n} tiszta kör átlaga", { n: s.clean }) : "");

    const hasVe = has(s.ve) && s.ve > 0;
    $("#s-ve").style.opacity = hasVe ? "1" : ".45";
    $("#s-ve-v").textContent = hasVe ? Fmt.num(s.ve, 1) : "–";
    $("#s-ve-bar").style.width = (hasVe ? Math.min(100, s.ve) : 0) + "%";
    this.marker($("#s-ve-need"), has(s.veNeed) ? s.veNeed / 100 : null);
    $("#s-vpl").textContent = has(s.vpl) ? s.vpl.toFixed(2) + " %" : "–";
    $("#s-vlaps").textContent = has(s.veLaps) ? T("{n} kör", { n: s.veLaps.toFixed(1) }) : "–";
    $("#s-vneed").textContent = has(s.veNeed) ? s.veNeed.toFixed(1) + " %" : "–";

    $("#s-togo").textContent = has(s.lapsToGo) ? s.lapsToGo.toFixed(1) : "–";
    $("#s-timeleft").textContent = has(s.timeLeft) ? Fmt.clock(s.timeLeft) : "–";
    $("#s-lapt").textContent = Fmt.lap(s.lapT);

    // --- boxkiallas
    $("#s-pitby").textContent = has(s.pitBy) ? T("{n}. kör", { n: Math.floor(s.pitBy) }) : "–";
    $("#s-stops").textContent = has(s.stops) ? (s.stops === 0 ? T("nem kell") : s.stops + "×") : "–";
    $("#s-stint").textContent = has(s.stintLaps) ? T("{n} kör", { n: s.stintLaps.toFixed(0) }) : "–";
    const add = [];
    if (has(s.addFuel)) add.push(T("tankolj <b>{x} L</b>", { x: s.addFuel.toFixed(1) }));
    if (has(s.addVe)) add.push(T("VE <b>{x} %</b>", { x: s.addVe.toFixed(0) }));
    $("#s-add").innerHTML = add.length ? T("Kiálláskor: ") + add.join(" · ") + T(" (fél kör tartalékkal)")
      : (s.limitBy ? T("Ami előbb elfogy: <b>{x}</b>", { x: s.limitBy === "ve" ? "Virtual Energy" : T("üzemanyag") }) : "");

    this.verdict(s, m);
    this.hist(s.hist || []);
  },

  marker(node, frac) {
    if (frac == null || !isFinite(frac) || frac > 1.02) { node.style.display = "none"; return; }
    node.style.display = "block";
    node.style.left = `calc(${Math.max(0, frac) * 100}% - 1.5px)`;
  },

  verdict(s, m) {
    const v = $("#s-verdict"), sub = $("#s-verdict-sub");
    const has = (x) => x != null && isFinite(x);
    // tartalek korokben, a szukosebb eroforras szerint
    const margins = [];
    if (has(s.fuelMargin) && s.fpl) margins.push(["fuel", s.fuelMargin / s.fpl]);
    if (has(s.veMargin) && s.vpl) margins.push(["ve", s.veMargin / s.vpl]);
    if (!has(s.lapsToGo) || !margins.length) {
      v.className = "verdict";
      v.textContent = has(s.limitLaps) ? T("Elég még {n} körre", { n: s.limitLaps.toFixed(1) }) : T("Gyűjtöm az adatokat…");
      sub.innerHTML = has(s.limitLaps) ? T("Nincs célidő / körszám (edzés?). A szűkebb: <b>{x}</b>.", { x: s.limitBy === "ve" ? "VE" : T("üzemanyag") })
        : T("Egy teljes kör után már becsül, két tiszta kör után pontos.");
      return;
    }
    margins.sort((a, b) => a[1] - b[1]);
    const [which, ml] = margins[0];
    const res = which === "ve" ? "VE" : T("üzemanyag");
    const save = which === "ve" ? T("{x} %/kör", { x: Fmt.num(s.veSave, 2) }) : T("{x} L/kör", { x: Fmt.num(s.fuelSave, 2) });
    const now = which === "ve" ? `${Fmt.num(s.vpl, 2)} %` : `${Fmt.num(s.fpl, 2)} L`;
    if (ml >= 0.5) {
      v.className = "verdict good";
      v.textContent = T("Beérsz kiállás nélkül");
      sub.innerHTML = T("Tartalék: <b>+{n} kör</b> ({res})", { n: ml.toFixed(1), res }) +
        (margins[1] ? T(" · {res}: +{n} kör", { res: margins[1][0] === "ve" ? "VE" : T("üzemanyag"), n: margins[1][1].toFixed(1) }) : "");
    } else if (ml >= 0) {
      v.className = "verdict tight";
      v.textContent = T("Épphogy beérsz");
      sub.innerHTML = T("Tartalék csak {n} kör. Ne lépd túl: <b>{save}</b> (most {now}).", { n: ml.toFixed(2), save, now });
    } else if (ml > -1.2 && s.stops <= 1) {
      v.className = "verdict bad";
      v.textContent = T("Spórolni kell – vagy kiállás");
      sub.innerHTML = T("Hiány: <b>{n} kör</b> {res}. Kiállás nélkül legfeljebb <b>{save}</b> (most {now}).", { n: (-ml).toFixed(1), res, save, now });
    } else {
      v.className = "verdict bad";
      v.textContent = T("Kiállás kell") + (s.stops > 1 ? ` (${s.stops}×)` : "");
      sub.innerHTML = T("{res} a(z) <b>{n}. kör</b> végéig elég.", { res: T(res === "VE" ? "A VE" : "Az üzemanyag"), n: Math.floor(s.pitBy) });
    }
  },

  hist(h) {
    const box = $("#s-hist");
    if (!h.length) { box.replaceChildren(el("span", "lbl hint", T("Még nincs teljes kör."))); return; }
    const fmax = Math.max(...h.map((x) => x.f || 0), 0.01);
    const vmax = Math.max(...h.map((x) => x.v || 0), 0.01);
    box.replaceChildren(...h.map((x) => {
      const c = el("div", "hcol" + (x.pit || x.inv ? " x" : ""));
      const bars = el("div", "hbars");
      const f = el("i"); f.style.height = Math.max(0, (x.f || 0) / fmax * 100) + "%";
      const v = el("i", "v"); v.style.height = Math.max(0, (x.v || 0) / vmax * 100) + "%";
      f.title = Fmt.num(x.f, 2) + " L"; v.title = Fmt.num(x.v, 2) + " %";
      bars.append(f, v);
      c.append(bars, el("small", "", x.f > 0 ? x.f.toFixed(2) : "–"), el("small", "", String(x.n ?? "")));
      return c;
    }));
  },
});
