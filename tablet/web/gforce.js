"use strict";
// G-ero ful: F1-stilusu G-kor, csucsertekek, sebesseg, pedalok.

(() => {
const opts = { dir: "felt", scale: "auto", trail: "1.2", env: "1" };
try { Object.assign(opts, JSON.parse(localStorage.getItem("gopts") || "{}")); } catch (e) { /* nincs tarolo */ }
const saveOpts = () => { try { localStorage.setItem("gopts", JSON.stringify(opts)); } catch (e) { /* - */ } };

const target = { lat: 0, lon: 0 };
const shown  = { lat: 0, lon: 0 };
const peaks  = { l: 0, r: 0, b: 0, a: 0 };
const ENV_BINS = 72;
let env = new Float32Array(ENV_BINS);
let trail = [];
let live = false;
let scaleShown = 2;
let lastPeakText = 0;

function updatePeaks(lat, lon) {
  if (lat > peaks.l) peaks.l = lat;          // bal kanyar: az erzett ero jobbra
  if (-lat > peaks.r) peaks.r = -lat;
  if (lon > peaks.b) peaks.b = lon;
  if (-lon > peaks.a) peaks.a = -lon;
  const mag = Math.hypot(lat, lon);
  const bin = binOf(lat, lon);
  if (mag > env[bin]) env[bin] = mag;
  const now = performance.now();
  if (now - lastPeakText > 150) {
    lastPeakText = now;
    $("#pk-l").textContent = peaks.l.toFixed(2);
    $("#pk-r").textContent = peaks.r.toFixed(2);
    $("#pk-b").textContent = peaks.b.toFixed(2);
    $("#pk-a").textContent = peaks.a.toFixed(2);
  }
}

function binOf(x, y) {
  const a = Math.atan2(y, x);
  return ((Math.round(a / (2 * Math.PI) * ENV_BINS) % ENV_BINS) + ENV_BINS) % ENV_BINS;
}

function resetPeaks() {
  Object.keys(peaks).forEach((k) => { peaks[k] = 0; });
  env = new Float32Array(ENV_BINS);
  lastPeakText = 0;
  updatePeaks(0, 0);
  const el = $("#peaks");
  el.classList.remove("flash"); void el.offsetWidth; el.classList.add("flash");
}

function updateCar(m) {
  $("#spd").textContent = Math.round(m.spd);
  $("#gear").textContent = m.gear < 0 ? "R" : m.gear === 0 ? "N" : m.gear;
  $("#bb").textContent = m.bb > 0 && m.bb < 100 ? m.bb.toFixed(1) : "–";
  $("#thr").style.width = (Math.max(0, Math.min(1, m.thr)) * 100) + "%";
  $("#brk").style.width = (Math.max(0, Math.min(1, m.brk)) * 100) + "%";
  const r = m.maxrpm > 0 ? Math.min(1, m.rpm / m.maxrpm) : 0;
  const rpm = $(".rpm");
  $("#rpm-bar").style.width = (r * 100) + "%";
  rpm.style.setProperty("--full", rpm.clientWidth + "px");
  rpm.classList.toggle("limit", r > 0.97);
}

function updateReadout(lat, lon) {
  const tot = Math.hypot(lat, lon);
  $("#tot").textContent = tot.toFixed(2);
  $("#lat").textContent = Math.abs(lat).toFixed(2);
  $("#lon").textContent = Math.abs(lon).toFixed(2);
  $("#lat-lbl").textContent = T(lat > 0.05 ? "BAL KANYAR" : lat < -0.05 ? "JOBB KANYAR" : "OLDAL");
  $("#lon-lbl").textContent = T(lon > 0.05 ? "FÉKEZÉS" : lon < -0.05 ? "GYORSÍTÁS" : "HOSSZ");
}

// ---------------------------------------------------------------- rajzolas
const cv = $("#meter");
const ctx = cv.getContext("2d");
let W = 0, H = 0, DPR = 1;

function resize() {
  const r = cv.getBoundingClientRect();
  DPR = Math.min(3, window.devicePixelRatio || 1);
  W = r.width; H = r.height;
  cv.width = Math.round(W * DPR); cv.height = Math.round(H * DPR);
}
new ResizeObserver(resize).observe(cv);

function wantedScale() {
  if (opts.scale !== "auto") return +opts.scale;
  const m = Math.max(peaks.l, peaks.r, peaks.b, peaks.a, Math.hypot(shown.lat, shown.lon));
  return m < 1.75 ? 2 : m < 2.65 ? 3 : 4;
}

function draw(now) {
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  ctx.clearRect(0, 0, W, H);
  const size = Math.min(W, H);
  if (size < 40) return;
  const cx = W / 2, cy = H / 2;
  const R = size / 2 - 14;
  scaleShown += (wantedScale() - scaleShown) * 0.08;
  const k = R / scaleShown;                    // pixel / G
  const sgn = opts.dir === "accel" ? -1 : 1;
  const px = (lat) => cx + sgn * lat * k;      // erzett ero: bal kanyarban jobbra
  const py = (lon) => cy - sgn * lon * k;

  // korlap
  const bg = ctx.createRadialGradient(cx, cy - R * 0.3, R * 0.1, cx, cy, R);
  bg.addColorStop(0, "rgba(40,46,64,.55)");
  bg.addColorStop(1, "rgba(8,10,16,.75)");
  ctx.fillStyle = bg;
  ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.fill();

  // gyuruk 0.5 G-nkent
  ctx.font = `700 ${Math.max(9, size * 0.028)}px "Segoe UI", system-ui, sans-serif`;
  ctx.textAlign = "left"; ctx.textBaseline = "middle";
  for (let g = 0.5; g <= scaleShown + 0.01; g += 0.5) {
    const rr = g * k;
    if (rr > R + 0.5) break;
    const major = Math.abs(g - Math.round(g)) < 0.01;
    ctx.setLineDash(major ? [] : [3, 5]);
    ctx.strokeStyle = major ? "rgba(255,255,255,.22)" : "rgba(255,255,255,.09)";
    ctx.lineWidth = major ? 1.2 : 1;
    ctx.beginPath(); ctx.arc(cx, cy, rr, 0, Math.PI * 2); ctx.stroke();
    if (major) {
      ctx.fillStyle = "rgba(154,163,178,.85)";
      const a = -Math.PI / 4;
      ctx.fillText(g + "G", cx + Math.cos(a) * rr + 4, cy + Math.sin(a) * rr - 6);
    }
  }
  ctx.setLineDash([]);

  // kereszt
  ctx.strokeStyle = "rgba(255,255,255,.12)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(cx - R, cy); ctx.lineTo(cx + R, cy);
  ctx.moveTo(cx, cy - R); ctx.lineTo(cx, cy + R);
  ctx.stroke();

  // perem
  const rim = ctx.createLinearGradient(cx, cy - R, cx, cy + R);
  rim.addColorStop(0, "rgba(255,120,120,.75)");
  rim.addColorStop(0.5, "rgba(255,255,255,.18)");
  rim.addColorStop(1, "rgba(255,255,255,.08)");
  ctx.strokeStyle = rim; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.stroke();

  // tengelyfeliratok
  ctx.fillStyle = "rgba(154,163,178,.9)";
  ctx.textAlign = "center";
  ctx.font = `700 ${Math.max(9, size * 0.026)}px "Segoe UI", system-ui, sans-serif`;
  const top = T(sgn > 0 ? "FÉK" : "GÁZ"), bottom = T(sgn > 0 ? "GÁZ" : "FÉK");
  const lab = (t, x, y) => {
    const w = ctx.measureText(t).width + 10;
    ctx.fillStyle = "rgba(8,10,16,.85)";
    ctx.fillRect(x - w / 2, y - 8, w, 16);
    ctx.fillStyle = "rgba(154,163,178,.95)";
    ctx.fillText(t, x, y);
  };
  lab(top, cx, cy - R);
  lab(bottom, cx, cy + R);

  // G-G burkologorbe
  if (opts.env === "1" && env.some((v) => v > 0.15)) {
    ctx.beginPath();
    for (let i = 0; i <= ENV_BINS; i++) {
      const j = i % ENV_BINS;
      // a szomszedos csucsok vetulete (cos), igy sima "tapadasi kor" alakot kap
      let v = 0;
      for (let d = -6; d <= 6; d++) {
        v = Math.max(v, env[(j + d + ENV_BINS) % ENV_BINS] * Math.cos(d / ENV_BINS * Math.PI * 2));
      }
      const a = j / ENV_BINS * Math.PI * 2;
      const x = px(Math.cos(a) * v), y = py(Math.sin(a) * v);
      i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
    }
    ctx.closePath();
    ctx.fillStyle = "rgba(255,77,79,.08)";
    ctx.fill();
    ctx.strokeStyle = "rgba(255,120,120,.45)";
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }

  // nyomvonal
  const span = +opts.trail * 1000;
  trail.push({ x: shown.lat, y: shown.lon, t: now });
  while (trail.length && now - trail[0].t > Math.max(span, 1)) trail.shift();
  if (span > 0 && trail.length > 2) {
    ctx.lineCap = "round";
    for (let i = 1; i < trail.length; i++) {
      const a = 1 - (now - trail[i].t) / span;
      ctx.strokeStyle = `rgba(255,${110 + 80 * a | 0},${110 + 60 * a | 0},${a * 0.8})`;
      ctx.lineWidth = 1 + a * 3.5;
      ctx.beginPath();
      ctx.moveTo(px(trail[i - 1].x), py(trail[i - 1].y));
      ctx.lineTo(px(trail[i].x), py(trail[i].y));
      ctx.stroke();
    }
  }

  // vektor + pont
  const dx = px(shown.lat), dy = py(shown.lon);
  ctx.strokeStyle = "rgba(255,255,255,.35)";
  ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(dx, dy); ctx.stroke();
  ctx.fillStyle = "rgba(255,255,255,.5)";
  ctx.beginPath(); ctx.arc(cx, cy, 2.5, 0, Math.PI * 2); ctx.fill();

  const dr = Math.max(7, size * 0.032);
  const glow = ctx.createRadialGradient(dx, dy, 0, dx, dy, dr * 3.2);
  glow.addColorStop(0, "rgba(255,77,79,.75)");
  glow.addColorStop(1, "rgba(255,77,79,0)");
  ctx.fillStyle = glow;
  ctx.beginPath(); ctx.arc(dx, dy, dr * 3.2, 0, Math.PI * 2); ctx.fill();
  const dot = ctx.createRadialGradient(dx - dr * 0.3, dy - dr * 0.35, 0, dx, dy, dr);
  dot.addColorStop(0, "#ffffff");
  dot.addColorStop(0.55, "#ffd0d0");
  dot.addColorStop(1, "#ff4d4f");
  ctx.fillStyle = dot;
  ctx.beginPath(); ctx.arc(dx, dy, dr, 0, Math.PI * 2); ctx.fill();
}


let prevT = performance.now();
let lastText = 0;
let visible = false;

App.register({
  init() {
    const bindOpt = (id, key) => {
      const s = $(id);
      s.value = opts[key];
      s.addEventListener("change", () => { opts[key] = s.value; saveOpts(); trail = []; });
    };
    bindOpt("#opt-dir", "dir");
    bindOpt("#opt-scale", "scale");
    bindOpt("#opt-trail", "trail");
    $("#peaks").addEventListener("click", resetPeaks);
  },
  onShow(tab) { visible = tab === "g"; if (visible) { trail = []; resize(); } },
  onLive(on) { live = on; },
  onFast(m) {
    target.lat = m.lat;
    target.lon = m.lon;
    updatePeaks(m.lat, m.lon);
    if (visible) updateCar(m);
  },
  frame(now) {
    const dt = Math.min(0.1, (now - prevT) / 1000);
    prevT = now;
    const a = 1 - Math.exp(-dt / 0.045);
    shown.lat += ((live ? target.lat : 0) - shown.lat) * a;
    shown.lon += ((live ? target.lon : 0) - shown.lon) * a;
    if (!visible) return;
    if (now - lastText > 66) { lastText = now; updateReadout(shown.lat, shown.lon); }
    draw(now);
  },
});
})();
