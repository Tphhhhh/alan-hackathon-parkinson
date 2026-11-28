// Démo live : webcam → MediaPipe Hand Landmarker (navigateur) → repères envoyés au serveur → note de Rochester.
import { FilesetResolver, HandLandmarker, DrawingUtils } from "/static/vendor/tasks-vision/vision_bundle.mjs";

const $ = (id) => document.getElementById(id);
const video = $("video");
const overlay = $("overlay");
const octx = overlay.getContext("2d");
const curve = $("curve");
const cctx = curve.getContext("2d");

const TARGET_TAPS = 10;
const MAX_TEST_MS = 20000;
const END_DELAY_MS = 600;       // on laisse finir la dernière fermeture avant d'arrêter
const HANDEDNESS_MIN = 0.9;     // seuil de Rochester
const CLOSED_DEG = 12;          // doigts fermés (Rochester exige un creux < 10° entre deux pics)
const CURVE_WINDOW_MS = 8000;

const HAND_FR = { left: "gauche", right: "droite" };
const MOMENTS = {
  off_matin: "Réveil, avant prise",
  pic_on: "1 h après prise",
  fin_de_dose: "Avant une prise",
  demande: "À la demande",
};
const READABLE = [
  ["frequency_median_denoised", "Fréquence", "tap/s", 1],
  ["amplitude_median_denoised", "Amplitude médiane", "°", 0],
  ["speed_median_denoised", "Vitesse médiane", "°/s", 0],
  ["amplitude_decrement_last_to_first_half_denoised", "Baisse d'amplitude", "°", 0],
  ["numInterruptions_denoised", "Interruptions", "", 0],
  ["maxFreezeDuration_denoised", "Plus long arrêt", "s", 1],
];

let landmarker = null;
let drawer = null;
let hand = "right";
let meal = false;
let state = "idle";             // idle | countdown | recording | scoring | result
let frames = [];
let testStart = 0;
let tap = null;
let lastTs = -1;
let lastHands = [];
const curvePts = [];            // {t, a}
const tapMarks = [];            // instants des tapotements comptés
const fpsTimes = [];

// ------------------------------------------------------------------ outils de calcul (identiques au serveur)
const fmt = (v, d = 0) => Number(v).toLocaleString("fr-FR", { minimumFractionDigits: d, maximumFractionDigits: d });
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

function targetLabel() {
  // MediaPipe Tasks 1.x : étiquette = vraie main du sujet pour une image non inversée (c'est le cas de la vidéo
  // envoyée au modèle ; seul l'affichage est en miroir).
  return hand === "left" ? "Left" : "Right";
}

function pickHand(hands) {
  const m = hands.filter((h) => h.label === targetLabel() && h.score > HANDEDNESS_MIN);
  if (m.length === 1) return m[0];
  if (m.length === 2) return dist(m[0].points[0], m[0].points[4]) >= dist(m[1].points[0], m[1].points[4]) ? m[0] : m[1];
  return null;
}

function angleOf(points, w, h) {
  const px = (i) => [Math.trunc(points[i][0] * w), Math.trunc(points[i][1] * h)];
  const [W, T, I] = [px(0), px(4), px(8)];
  const wt = [T[0] - W[0], T[1] - W[1]];
  const wi = [I[0] - W[0], I[1] - W[1]];
  const n = Math.hypot(...wt) * Math.hypot(...wi);
  if (!n) return null;
  return (Math.acos(Math.min((wt[0] * wi[0] + wt[1] * wi[1]) / n, 1)) * 180) / Math.PI;
}

// ------------------------------------------------------------------ démarrage
async function init() {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 }, facingMode: "user" },
      audio: false,
    });
    video.srcObject = stream;
    await video.play();
  } catch (e) {
    setHint(`Caméra indisponible : ${e.message}`, "warn");
    setEngine("Caméra indisponible", "err");
    return;
  }
  setHint("Chargement du suivi de la main…");
  try {
    const fileset = await FilesetResolver.forVisionTasks("/static/vendor/tasks-vision/wasm");
    let delegate = "GPU";
    try {
      landmarker = await createLandmarker(fileset, "GPU");
    } catch {
      delegate = "CPU";
      landmarker = await createLandmarker(fileset, "CPU");
    }
    drawer = new DrawingUtils(octx);
    setEngine(`Suivi de la main prêt (${delegate})`, "ok");
  } catch (e) {
    setEngine(`MediaPipe n'a pas démarré : ${e.message}`, "err");
    return;
  }
  overlay.width = video.videoWidth;
  overlay.height = video.videoHeight;
  $("start").disabled = false;
  requestFrame();
}

function createLandmarker(fileset, delegate) {
  return HandLandmarker.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: "/models/hand_landmarker.task", delegate },
    runningMode: "VIDEO",
    numHands: 2,
  });
}

function requestFrame() {
  if ("requestVideoFrameCallback" in HTMLVideoElement.prototype) video.requestVideoFrameCallback(onFrame);
  else requestAnimationFrame(() => onFrame(performance.now()));
}

// ------------------------------------------------------------------ boucle image par image
function onFrame(now) {
  if (now > lastTs && video.readyState >= 2) {
    lastTs = now;
    try {
      processFrame(now);
    } catch (e) {
      console.error(e);
    }
  }
  requestFrame();
}

function processFrame(ts) {
  const res = landmarker.detectForVideo(video, ts);
  const cats = res.handedness || res.handednesses || [];
  const hands = (res.landmarks || []).map((lms, i) => ({
    label: cats[i]?.[0]?.categoryName ?? "?",
    score: cats[i]?.[0]?.score ?? 0,
    points: lms.map((p) => [Math.round(p.x * 1e5) / 1e5, Math.round(p.y * 1e5) / 1e5]),
    raw: lms,
  }));
  lastHands = hands;
  const W = video.videoWidth;
  const H = video.videoHeight;
  const sel = pickHand(hands);
  const a = sel ? angleOf(sel.points, W, H) : null;

  draw(hands, sel);
  trackFps(ts);
  curvePts.push({ t: ts, a });
  while (curvePts.length && ts - curvePts[0].t > CURVE_WINDOW_MS) curvePts.shift();
  while (tapMarks.length && ts - tapMarks[0] > CURVE_WINDOW_MS) tapMarks.shift();
  drawCurve(ts);

  if (state === "recording") {
    frames.push({ t: ts, hands: hands.map(({ label, score, points }) => ({ label, score, points })) });
    countTap(a, ts);
    const elapsed = ts - testStart;
    if ((tap.doneAt && ts - tap.doneAt > END_DELAY_MS) || elapsed > MAX_TEST_MS) finishTest();
  } else if (state === "idle" || state === "result") {
    updateHint(hands, sel, W, H);
  }
}

function countTap(a, ts) {
  if (a == null) return;
  const recent = tap.peaks.slice(-3);
  const ref = recent.length ? recent.reduce((s, v) => s + v, 0) / recent.length : 30;
  const openThr = Math.max(15, 0.35 * ref);
  if (!tap.open && a > openThr) {
    tap.open = true;
    tap.peak = a;
  } else if (tap.open) {
    tap.peak = Math.max(tap.peak, a);
    if (a < CLOSED_DEG) {
      tap.open = false;
      tap.peaks.push(tap.peak);
      tapMarks.push(ts);
      $("tapCount").textContent = tap.peaks.length;
      if (tap.peaks.length >= TARGET_TAPS && !tap.doneAt) tap.doneAt = ts;
    }
  }
}

function trackFps(ts) {
  fpsTimes.push(ts);
  while (fpsTimes.length && ts - fpsTimes[0] > 1000) fpsTimes.shift();
  $("fps").textContent = `${fpsTimes.length} img/s`;
}

// ------------------------------------------------------------------ dessin
function draw(hands, sel) {
  octx.clearRect(0, 0, overlay.width, overlay.height);
  for (const h of hands) {
    const mine = h === sel;
    drawer.drawConnectors(h.raw, HandLandmarker.HAND_CONNECTIONS, {
      color: mine ? "rgba(255,255,255,0.9)" : "rgba(255,255,255,0.35)",
      lineWidth: mine ? 3 : 2,
    });
    drawer.drawLandmarks(h.raw, { color: mine ? "#2e63e8" : "rgba(255,255,255,0.4)", radius: mine ? 4 : 2, lineWidth: 1 });
  }
  if (!sel) return;
  const P = (i) => [sel.raw[i].x * overlay.width, sel.raw[i].y * overlay.height];
  const [w, t, i] = [P(0), P(4), P(8)];
  octx.lineWidth = 6;
  octx.lineCap = "round";
  octx.strokeStyle = "#ffb703";
  octx.beginPath();
  octx.moveTo(...t);
  octx.lineTo(...w);
  octx.lineTo(...i);
  octx.stroke();
  for (const p of [t, i]) {
    octx.fillStyle = "#ffb703";
    octx.beginPath();
    octx.arc(p[0], p[1], 9, 0, Math.PI * 2);
    octx.fill();
  }
}

function sizeCanvas(c) {
  const r = window.devicePixelRatio || 1;
  const w = Math.round(c.clientWidth * r);
  const h = Math.round(c.clientHeight * r);
  if (c.width !== w || c.height !== h) {
    c.width = w;
    c.height = h;
  }
  return r;
}

function drawCurve(now) {
  const r = sizeCanvas(curve);
  const W = curve.width;
  const H = curve.height;
  cctx.clearRect(0, 0, W, H);
  const yOf = (a) => H - (Math.min(a, 90) / 90) * (H - 8 * r) - 4 * r;
  const xOf = (t) => W - ((now - t) / CURVE_WINDOW_MS) * W;

  if (state === "recording") {
    cctx.fillStyle = "rgba(46, 99, 232, 0.07)";
    cctx.fillRect(Math.max(0, xOf(testStart)), 0, W, H);
  }
  cctx.strokeStyle = "#e2e6ef";
  cctx.lineWidth = r;
  cctx.font = `${11 * r}px system-ui`;
  cctx.fillStyle = "#8a93a6";
  for (const g of [0, 30, 60, 90]) {
    cctx.beginPath();
    cctx.moveTo(0, yOf(g));
    cctx.lineTo(W, yOf(g));
    cctx.stroke();
    cctx.fillText(`${g}°`, 4 * r, yOf(g) - 3 * r);
  }
  cctx.strokeStyle = "rgba(46,99,232,0.35)";
  for (const t of tapMarks) {
    cctx.beginPath();
    cctx.moveTo(xOf(t), 0);
    cctx.lineTo(xOf(t), H);
    cctx.stroke();
  }
  cctx.strokeStyle = "#2e63e8";
  cctx.lineWidth = 2.5 * r;
  cctx.lineJoin = "round";
  cctx.beginPath();
  let pen = false;
  for (const p of curvePts) {
    if (p.a == null) {
      pen = false;
      continue;
    }
    if (pen) cctx.lineTo(xOf(p.t), yOf(p.a));
    else cctx.moveTo(xOf(p.t), yOf(p.a));
    pen = true;
  }
  cctx.stroke();
}

let lastTaps = [];
function drawBars(taps) {
  lastTaps = taps || [];
  const c = $("bars");
  const ctx = c.getContext("2d");
  const r = sizeCanvas(c);
  const W = c.width;
  const H = c.height;
  ctx.clearRect(0, 0, W, H);
  if (!taps?.length) return;
  const max = Math.max(60, ...taps.map((t) => t.amplitude));
  const gap = 6 * r;
  const bw = (W - gap * (taps.length - 1)) / taps.length;
  taps.forEach((t, k) => {
    const h = (t.amplitude / max) * (H - 18 * r);
    ctx.fillStyle = "#2e63e8";
    ctx.fillRect(k * (bw + gap), H - h, bw, h);
    ctx.fillStyle = "#5d6679";
    ctx.font = `${10 * r}px system-ui`;
    ctx.textAlign = "center";
    ctx.fillText(`${Math.round(t.amplitude)}°`, k * (bw + gap) + bw / 2, H - h - 4 * r);
  });
}

// ------------------------------------------------------------------ aide au cadrage
function updateHint(hands, sel, W, H) {
  if (!hands.length) return setHint(`Montrez votre main ${HAND_FR[hand]} à la caméra`);
  if (!sel) {
    const other = hands.some((h) => h.label !== targetLabel() && h.score > HANDEDNESS_MIN);
    return setHint(other ? `Je vois votre autre main : montrez la main ${HAND_FR[hand]}` : "Gardez la main bien visible", "warn");
  }
  const size = dist([sel.points[0][0] * W, sel.points[0][1] * H], [sel.points[9][0] * W, sel.points[9][1] * H]) / H;
  if (size < 0.12) return setHint("Approchez un peu la main", "warn");
  if (size > 0.45) return setHint("Reculez un peu la main", "warn");
  setHint(`Main ${HAND_FR[hand]} détectée · prêt`, "ok");
}

function setHint(text, kind = "") {
  const el = $("hint");
  el.textContent = text;
  el.className = `hint ${kind}`;
}

function setEngine(text, kind = "") {
  const el = $("engine");
  el.textContent = text;
  el.className = `engine ${kind}`;
}

// ------------------------------------------------------------------ déroulé du test
async function startTest() {
  if (state === "countdown" || state === "recording" || state === "scoring" || !landmarker) return;
  state = "countdown";
  $("result").hidden = true;
  $("setup").hidden = false;   // le résultat remplace la carte de réglage ; on la remet pour le test
  $("start").disabled = true;
  $("hint").hidden = true;
  const cd = $("countdown");
  cd.hidden = false;
  for (const n of ["3", "2", "1"]) {
    cd.className = "countdown";
    cd.textContent = n;
    await sleep(800);
  }
  cd.className = "countdown go";
  cd.textContent = "Tapotez !";
  frames = [];
  tap = { open: false, peak: 0, peaks: [], doneAt: 0 };
  tapMarks.length = 0;
  $("tapCount").textContent = "0";
  $("counter").hidden = false;
  $("stop").hidden = false;
  testStart = lastTs;
  state = "recording";
  await sleep(700);
  cd.hidden = true;
}

async function finishTest() {
  if (state !== "recording") return;
  state = "scoring";
  $("stop").hidden = true;
  $("countdown").hidden = true;
  $("analysing").hidden = false;
  const body = {
    hand,
    mirrored: false,
    width: video.videoWidth,
    height: video.videoHeight,
    frames,
    context: {
      moment: $("moment").value,
      last_dose: $("lastDose").value || null,
      meal_last_hour: meal,
    },
  };
  let result;
  try {
    const resp = await fetch("/api/score", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    result = await resp.json();
    if (!resp.ok) result = { ok: false, error: result.detail ? JSON.stringify(result.detail) : `erreur ${resp.status}` };
  } catch (e) {
    result = { ok: false, error: `serveur injoignable (${e.message})` };
  }
  $("analysing").hidden = true;
  $("counter").hidden = true;
  $("hint").hidden = false;
  $("start").disabled = false;
  state = "result";
  const prev = [...sessionsCache].reverse()
    .find((s) => s.ok && s.hand === hand && s.timestamp?.startsWith(todayStr()));
  showResult(result, prev);
  loadHistory();
}

// ------------------------------------------------------------------ lecture du résultat : bon ou mauvais ?
// Zones = catégorie des neurologues dont la note médiane est la plus proche (seuils fournis par /api/zones).
const GMAX = 3.5;               // le modèle dépasse rarement 3,4 : jauge de 0 à 3,5
const ZONE_COLORS = ["#1f9d55", "#74b816", "#e0a100", "#e8590c", "#c92a2a"];
const ZONE_BG = ["#e9f7ef", "#f1f8e4", "#fdf5dc", "#fdeee4", "#fbe7e7"];
const MOMENT_SHORT = { off_matin: "Réveil", pic_on: "+1 h", fin_de_dose: "Avant prise", demande: "Bloqué" };
const DELTA_MIN = 0.35;         // écart d'indice jugé parlant entre deux tests (provisoire)
let zones = { thresholds: [0.5, 1.5, 2.5, 3.5], labels: ["Normal", "Minime", "Léger", "Modéré", "Sévère"] };
let sessionsCache = [];
let gaugeValue = null;
let gaugeAnim = 0;

const pad2 = (n) => String(n).padStart(2, "0");
function todayStr() {
  const d = new Date();   // date locale, comme les horodatages du serveur
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

// Position 0..1 sur la jauge et la courbe : chaque zone a la même place, sinon « Minime » et « Léger »
// (zones étroites) seraient illisibles.
function zpos(v) {
  const b = [0, ...zones.thresholds, GMAX];
  const x = Math.min(Math.max(v, 0), GMAX);
  let z = 0;
  while (z < 4 && x >= b[z + 1]) z++;
  return (z + (x - b[z]) / (b[z + 1] - b[z])) / 5;
}

function zoneOf(v) {
  let z = 0;
  while (z < zones.thresholds.length && v >= zones.thresholds[z]) z++;
  return z;
}

async function loadZones() {
  try {
    zones = await (await fetch("/api/zones")).json();
  } catch {
    /* seuils par défaut */
  }
  drawDay();
}

function drawGauge(target) {
  cancelAnimationFrame(gaugeAnim);
  gaugeValue = target;
  const t0 = performance.now();
  const step = (now) => {
    const k = Math.min((now - t0) / 900, 1);
    renderGauge(target == null ? null : target * (1 - Math.pow(1 - k, 3)));
    if (k < 1) gaugeAnim = requestAnimationFrame(step);
  };
  gaugeAnim = requestAnimationFrame(step);
}

function renderGauge(v) {
  const c = $("gauge");
  const ctx = c.getContext("2d");
  const r = sizeCanvas(c);
  const W = c.width;
  const H = c.height;
  ctx.clearRect(0, 0, W, H);
  const thick = 24 * r;
  const cy = H - 20 * r;
  const R = Math.min(W / 2 - thick, cy - thick / 2 - 2 * r);
  const cx = W / 2;
  const ang = (x) => Math.PI + zpos(x) * Math.PI;
  const bounds = [0, ...zones.thresholds, GMAX];
  const current = v == null ? null : zoneOf(v);
  ctx.lineWidth = thick;
  ctx.lineCap = "butt";   // sinon l'arrondi de l'aiguille de l'image précédente déborde sur les segments
  for (let z = 0; z < 5; z++) {
    const a0 = ang(bounds[z]);
    const a1 = ang(Math.min(bounds[z + 1], GMAX));
    if (a1 <= a0) continue;
    ctx.strokeStyle = ZONE_COLORS[z];
    ctx.globalAlpha = current == null || current === z ? 1 : 0.3;
    ctx.beginPath();
    ctx.arc(cx, cy, R, a0 + 0.015, a1 - 0.015);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  ctx.fillStyle = "#5d6679";
  ctx.font = `600 ${12 * r}px system-ui`;
  ctx.textAlign = "center";
  ctx.fillText("mieux", cx - R, cy + 16 * r);
  ctx.fillText("moins bien", cx + R, cy + 16 * r);
  if (v == null) return;
  const a = ang(v);
  ctx.strokeStyle = "#15203a";
  ctx.lineWidth = 6 * r;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.lineTo(cx + Math.cos(a) * (R - 4 * r), cy + Math.sin(a) * (R - 4 * r));
  ctx.stroke();
  ctx.fillStyle = "#15203a";
  ctx.beginPath();
  ctx.arc(cx, cy, 11 * r, 0, Math.PI * 2);
  ctx.fill();
}

function showResult(r, prev) {
  $("setup").hidden = true;
  const card = $("result");
  card.hidden = false;
  card.className = "card";
  const verdict = $("verdict");
  verdict.className = "verdict";
  $("resHand").textContent = HAND_FR[r.hand] ?? HAND_FR[hand];
  const err = $("resultError");
  if (!r.ok) {
    drawGauge(null);
    verdict.textContent = "Test à refaire";
    $("verdictText").textContent = "";
    $("scoreValue").textContent = "–";
    err.hidden = false;
    err.textContent = `Test non exploitable : ${r.error}. Recommencez avec la main bien visible et 10 tapotements amples.`;
    $("metrics").innerHTML = "";
    $("delta").hidden = true;
    drawBars([]);
  } else {
    err.hidden = true;
    const z = r.zone ?? zoneOf(r.severity);
    card.classList.add(`z${z}`);
    verdict.classList.add(`z${z}`);
    verdict.textContent = r.zone_label ?? zones.labels[z];
    $("verdictText").textContent = r.zone_text ?? "";
    $("scoreValue").textContent = `${fmt(r.severity, 1)} / 4`;
    drawGauge(r.severity);
    showDelta({ ...r, zone: z }, prev);
    $("metrics").innerHTML = READABLE.map(([k, label, unit, d]) =>
      `<div class="metric"><div class="v">${fmt(r.readable[k], d)}${unit ? `<small> ${unit}</small>` : ""}</div><div class="k">${label}</div></div>`,
    ).join("");
    drawBars(r.taps);
  }
  const extra = [];
  if (r.source_fps && r.source_fps < 24) extra.push(`Caméra lente (${fmt(r.source_fps, 0)} img/s) : la mesure de vitesse est moins fiable.`);
  $("warnings").innerHTML = [...(r.warnings || []), ...extra].map((w) => `<li>${w}</li>`).join("");
  card.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

function showDelta(r, prev) {
  const el = $("delta");
  if (!prev || prev.severity == null) {
    el.hidden = true;
    return;
  }
  const d = r.severity - prev.severity;
  const dz = r.zone - (prev.zone ?? zoneOf(prev.severity));
  const at = prev.timestamp.slice(11, 16);
  const from = `${prev.zone_label ?? zones.labels[zoneOf(prev.severity)]} → ${zones.labels[r.zone]}`;
  let cls = "same";
  let txt = `= Stable par rapport à ${at} (${zones.labels[r.zone]})`;
  if (d >= DELTA_MIN || (dz > 0 && d >= 0.15)) {
    cls = "worse";
    txt = `▼ Moins bien qu'à ${at} · ${from}`;
  } else if (d <= -DELTA_MIN || (dz < 0 && d <= -0.15)) {
    cls = "better";
    txt = `▲ Mieux qu'à ${at} · ${from}`;
  }
  el.className = `delta ${cls}`;
  el.textContent = txt;
  el.hidden = false;
}

function drawDay() {
  const c = $("day");
  const ctx = c.getContext("2d");
  const r = sizeCanvas(c);
  const W = c.width;
  const H = c.height;
  ctx.clearRect(0, 0, W, H);
  const padL = 62 * r;
  const padR = 10 * r;
  const padT = 6 * r;
  const padB = 34 * r;
  const y = (v) => padT + zpos(v) * (H - padT - padB);
  const bounds = [0, ...zones.thresholds, GMAX];
  ctx.font = `600 ${11 * r}px system-ui`;
  ctx.textBaseline = "middle";
  for (let z = 0; z < 5; z++) {   // bandes : en haut « Normal », en bas « Sévère » → une chute = moins bien
    const y0 = y(bounds[z]);
    const y1 = y(Math.min(bounds[z + 1], GMAX));
    ctx.fillStyle = ZONE_BG[z];
    ctx.fillRect(padL, y0, W - padL - padR, y1 - y0);
    ctx.fillStyle = ZONE_COLORS[z];
    ctx.textAlign = "right";
    ctx.fillText(zones.labels[z], padL - 6 * r, (y0 + y1) / 2);
  }
  const pts = sessionsCache
    .filter((s) => s.ok && s.hand === hand && s.timestamp?.startsWith(todayStr()))
    .slice(-8);
  if (!pts.length) {
    ctx.fillStyle = "#5d6679";
    ctx.textAlign = "center";
    ctx.font = `${12 * r}px system-ui`;
    ctx.fillText("Les tests de la journée s'afficheront ici", (padL + W - padR) / 2, (padT + H - padB) / 2);
    return;
  }
  const n = pts.length;
  const x = (i) => (n === 1 ? (padL + W - padR) / 2 : padL + 26 * r + (i * (W - padL - padR - 52 * r)) / (n - 1));
  ctx.strokeStyle = "#15203a";
  ctx.lineWidth = 2.5 * r;
  ctx.lineJoin = "round";
  ctx.beginPath();
  pts.forEach((p, i) => (i ? ctx.lineTo(x(i), y(p.severity)) : ctx.moveTo(x(i), y(p.severity))));
  ctx.stroke();
  pts.forEach((p, i) => {
    ctx.fillStyle = ZONE_COLORS[p.zone ?? zoneOf(p.severity)];
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = 2.5 * r;
    ctx.beginPath();
    ctx.arc(x(i), y(p.severity), 8 * r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#15203a";
    ctx.textAlign = "center";
    ctx.font = `600 ${11 * r}px system-ui`;
    ctx.fillText(p.timestamp.slice(11, 16), x(i), H - padB + 11 * r);
    ctx.fillStyle = "#5d6679";
    ctx.font = `${10 * r}px system-ui`;
    ctx.fillText(MOMENT_SHORT[p.context?.moment] ?? "", x(i), H - padB + 25 * r);
  });
}

async function loadHistory() {
  try {
    sessionsCache = await (await fetch("/api/sessions")).json();
  } catch {
    return;
  }
  const rows = sessionsCache.filter((r) => r.timestamp?.startsWith(todayStr())).slice().reverse();
  $("historyBody").innerHTML = rows.length
    ? rows.map((r) => `<tr><td>${r.timestamp.slice(11, 16)}</td><td>${HAND_FR[r.hand] ?? "–"}</td>`
      + `<td>${MOMENTS[r.context?.moment] ?? "–"}</td>`
      + `<td>${r.ok ? `<span class="pill s${r.zone}">${r.zone_label}</span>` : '<span class="muted">refusé</span>'}</td></tr>`).join("")
    : '<tr><td colspan="4" class="muted">Aucun test pour l\'instant</td></tr>';
  drawDay();
}

const sleep = (ms) => new Promise((res) => setTimeout(res, ms));

// ------------------------------------------------------------------ interface
function bindSeg(id, attr, onPick) {
  $(id).addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b || state === "recording" || state === "countdown") return;
    for (const x of $(id).querySelectorAll("button")) x.setAttribute("aria-pressed", String(x === b));
    onPick(b.dataset[attr]);
  });
}
bindSeg("handSeg", "hand", (v) => {
  hand = v;
  $("dayHand").textContent = HAND_FR[v];
  drawDay();
});
bindSeg("mealSeg", "meal", (v) => (meal = v === "true"));
$("start").addEventListener("click", startTest);
$("again").addEventListener("click", startTest);
$("stop").addEventListener("click", finishTest);
$("clear").addEventListener("click", async () => {
  await fetch("/api/sessions", { method: "DELETE" });
  loadHistory();
});
document.addEventListener("keydown", (e) => {
  if (e.code !== "Space" || e.target.matches("input, select")) return;
  e.preventDefault();
  if (state === "recording") finishTest();
  else startTest();
});
window.addEventListener("resize", () => {
  drawBars(lastTaps);
  drawDay();
  if (!$("result").hidden) renderGauge(gaugeValue);
});

const now = new Date();
$("lastDose").value = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
if (location.hash === "#debug") window.__debug = { showResult, drawDay };  // répétitions : afficher un résultat sans tapoter
loadZones();
loadHistory();
init();
