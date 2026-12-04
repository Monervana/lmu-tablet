"use strict";

const PAD_POS  = { "5": [0, 0], "6": [0, 1], "7": [0, 2], "8": [0, 3],
                   "1": [1, 0], "2": [1, 1], "3": [1, 2], "4": [1, 3] };
const KNOB_POS = { K1: [0, 0], K2: [0, 1], K3: [0, 2], K4: [0, 3],
                   K5: [1, 0], K6: [1, 1], K7: [1, 2], K8: [1, 3] };
const STEP_DEG = 18;      // ennyit fordul a jelolo lepesenkent
const IDLE_MS  = 1200;    // ennyi tetlenseg utan alszik ki a tekero

let cfg = null;
let dirty = false;
let running = false;
let selected = null;      // ["tekero"|"pad", index]
const knobs = [];         // {wrap, rot, count, name, angle, n, timer}
const pads  = [];         // {el, name}

const $ = (s) => document.querySelector(s);
const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

// ---------------------------------------------------------------- inditas
async function init() {
  cfg = await (await fetch("/api/config")).json();
  renderController();
  for (const k of ["nyomas_ms", "szunet_ms", "max_sor"]) {
    const inp = $("#" + k);
    inp.value = cfg.altalanos[k];
    inp.addEventListener("input", () => { cfg.altalanos[k] = inp.value; setDirty(true); });
  }
  const k5 = cfg.tekerok.findIndex((d) => d.label === "K5");
  select("tekero", k5 >= 0 ? k5 : 0);
  $("#save").addEventListener("click", save);
  $("#run").addEventListener("click", () => post("/api/run", { on: !running }));
  connect();
}

function renderController() {
  const padBox = $("#pads");
  cfg.padek.forEach((d, i) => {
    const [r, c] = PAD_POS[d.label] || [Math.floor(i / 4), i % 4];
    const p = el("div", "pad" + ((r + c) % 2 ? " red" : ""));
    p.style.gridRow = r + 1;
    p.style.gridColumn = c + 1;
    p.append(el("span", "pad-label", "PAD " + d.label), el("div", "pad-glow"));
    const name = el("span", "pad-name", d.nev);
    p.append(name);
    p.addEventListener("click", () => select("pad", i));
    padBox.append(p);
    pads.push({ el: p, name });
  });

  const knobBox = $("#knobs");
  cfg.tekerok.forEach((d, i) => {
    const [r, c] = KNOB_POS[d.label] || [Math.floor(i / 4), i % 4];
    const w = el("div", "knob-wrap");
    w.style.gridRow = r + 1;
    w.style.gridColumn = c + 1;
    const knob = el("div", "knob");
    const cap = el("div", "knob-cap");
    const rot = el("div", "knob-rot");
    rot.append(el("i", "knob-dot"));
    const count = el("span", "knob-count");
    cap.append(rot, count);
    knob.append(cap);
    const name = el("span", "knob-name", d.nev);
    w.append(el("span", "knob-label", d.label), knob, name);
    w.addEventListener("click", () => select("tekero", i));
    knobBox.append(w);
    knobs.push({ wrap: w, rot, count, name, angle: 0, n: 0, timer: null });
  });
}

// ---------------------------------------------------------------- kivalasztas, urlap
function select(kind, i) {
  selected = [kind, i];
  pads.forEach((p, j) => p.el.classList.toggle("selected", kind === "pad" && j === i));
  knobs.forEach((k, j) => k.wrap.classList.toggle("selected", kind === "tekero" && j === i));
  renderDetails();
}

function field(label, control) {
  return [el("span", "lbl", label), control];
}

function numInput(obj, key, min, max, onChange) {
  const inp = el("input");
  inp.type = "number"; inp.min = min; inp.max = max; inp.value = obj[key];
  inp.addEventListener("input", () => { obj[key] = inp.value; setDirty(true); if (onChange) onChange(); });
  return inp;
}

function renderDetails() {
  const [kind, i] = selected;
  const d = kind === "tekero" ? cfg.tekerok[i] : cfg.padek[i];
  $("#detail-title").textContent = kind === "tekero" ? `Tekerő ${d.label}` : `Pad ${d.label}`;
  const body = $("#detail-body");
  body.replaceChildren();
  const form = el("div", "form");

  // funkcio neve + tanitas
  const name = el("input");
  name.type = "text"; name.value = d.nev; name.maxLength = 40;
  name.addEventListener("input", () => {
    d.nev = name.value;
    (kind === "tekero" ? knobs : pads)[i].name.textContent = name.value || d.label;
    setDirty(true);
  });
  const learn = el("button", "btn", "Tanít (MIDI-szám felismerése)");
  learn.addEventListener("click", () => post("/api/learn", { kind, i }));
  const r1 = el("div", "row");
  r1.append(name, learn);
  form.append(...field("Funkció", r1));

  // MIDI
  const r2 = el("div", "row");
  const numKey = kind === "tekero" ? "cc" : "hang";
  r2.append(el("span", "mini", "Csatorna"), numInput(d, "csatorna", 1, 16),
            el("span", "mini", kind === "tekero" ? "CC szám" : "Hang"), numInput(d, numKey, 0, 127));
  form.append(...field("MIDI", r2));

  // vJoy
  const r3 = el("div", "row");
  if (kind === "tekero") {
    r3.append(el("span", "mini", "Gomb +"), numInput(d, "gomb_fel", 1, 128),
              el("span", "mini", "Gomb −"), numInput(d, "gomb_le", 1, 128));
  } else {
    r3.append(el("span", "mini", "Gomb"), numInput(d, "gomb", 1, 128),
              el("span", "hint", "A vJoy gomb addig van lenyomva, amíg a padet nyomod."));
  }
  form.append(...field("vJoy", r3));

  if (kind === "tekero") {
    // erzekenyseg csuszka
    const r4 = el("div", "row");
    const range = el("input");
    range.type = "range"; range.min = 1; range.max = 100; range.value = d.erzekenyseg;
    const val = el("span", "sens-val", d.erzekenyseg);
    const paint = () => range.style.setProperty("--v", ((range.value - 1) / 99 * 100) + "%");
    paint();
    range.addEventListener("input", () => {
      d.erzekenyseg = range.value; val.textContent = range.value; paint(); setDirty(true);
    });
    r4.append(range, val, el("span", "hint", "1 = lassú (sok tekerés / lépés) · 100 = minden kattanás egy lépés"));
    form.append(...field("Érzékenység", r4));

    // forditott irany
    const sw = el("label", "switch");
    const cb = el("input");
    cb.type = "checkbox"; cb.checked = d.forditott === "igen";
    cb.addEventListener("change", () => { d.forditott = cb.checked ? "igen" : "nem"; setDirty(true); });
    sw.append(cb, el("span", "track"), document.createTextNode("Fordított irány"));
    form.append(...field("Irány", sw));
  }
  body.append(form);
}

// ---------------------------------------------------------------- szerver
async function post(url, obj) {
  try {
    const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" },
                                   body: JSON.stringify(obj) });
    const j = await res.json();
    if (!j.ok) toast(j.error || "Hiba történt.");
    return j;
  } catch (e) {
    toast("Nincs kapcsolat a programmal.");
    return { ok: false };
  }
}

async function save() {
  const j = await post("/api/config", cfg);
  if (j.ok) { setDirty(false); toast("Elmentve és alkalmazva."); }
}

function setDirty(v) {
  dirty = v;
  $("#dirty").classList.toggle("show", v);
}

window.addEventListener("beforeunload", (e) => { if (dirty) { e.preventDefault(); e.returnValue = ""; } });

function connect() {
  const es = new EventSource("/events");
  es.onmessage = (e) => handle(JSON.parse(e.data));
}

function handle(m) {
  switch (m.t) {
    case "knob":     knobQueued(m.i, m.n); break;
    case "knobsent": knobSent(m.i, m.up); break;
    case "pad":      pads[m.i] && pads[m.i].el.classList.toggle("on", m.down); break;
    case "midi":     setPill("#midi", "MIDI", m); break;
    case "vjoy":     setPill("#vjoy", "vJoy", m); break;
    case "tel":      setPill("#tel", "Tablet", m); break;
    case "run":
      running = m.on;
      $("#run").textContent = m.on ? "Leállítás" : "Indítás";
      break;
    case "log":      addLog(m); break;
    case "learned":  learned(m); break;
  }
}

function setPill(sel, label, m) {
  const p = $(sel);
  p.textContent = `${label}: ${m.text}`;
  p.className = "pill" + (m.ok === true ? " ok" : m.ok === false ? (label === "vJoy" ? " warn" : " bad") : "");
}

function addLog(m) {
  const box = $("#log");
  const line = el("div", /FIGYELEM|hiba|Hiba/.test(m.text) ? "warn" : "");
  line.append(el("span", "time", m.time), document.createTextNode(m.text));
  box.append(line);
  while (box.children.length > 120) box.firstChild.remove();
  box.scrollTop = box.scrollHeight;
}

function learned(m) {
  const d = m.kind === "tekero" ? cfg.tekerok[m.i] : cfg.padek[m.i];
  d.csatorna = String(m.csatorna);
  d[m.kind === "tekero" ? "cc" : "hang"] = String(m.num);
  setDirty(true);
  if (selected && selected[0] === m.kind && selected[1] === m.i) renderDetails();
  toast("Megtanulva – ne felejtsd el menteni.");
}

// ---------------------------------------------------------------- animaciok
function fmt(n) { return (n > 0 ? "+" : "−") + Math.abs(n); }

function knobIdle(k) {
  clearTimeout(k.timer);
  k.timer = setTimeout(() => {
    k.wrap.classList.remove("active", "up", "down");
    k.n = 0;
  }, IDLE_MS);
}

function knobQueued(i, n) {
  const k = knobs[i];
  if (!k) return;
  k.n = k.n * n > 0 ? k.n + n : n;
  k.count.textContent = fmt(k.n);
  k.wrap.classList.add("active");
  k.wrap.classList.toggle("up", n > 0);
  k.wrap.classList.toggle("down", n < 0);
  knobIdle(k);
}

function knobSent(i, up) {
  const k = knobs[i];
  if (!k) return;
  k.angle += up ? STEP_DEG : -STEP_DEG;
  k.rot.style.setProperty("--a", k.angle + "deg");
  k.wrap.classList.remove("flash");
  void k.wrap.offsetWidth;            // animacio ujrainditasa
  k.wrap.classList.add("flash");
  knobIdle(k);
}

let toastTimer = null;
function toast(text) {
  const t = $("#toast");
  t.textContent = text;
  t.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("show"), 2200);
}

init();
