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
      showLiveRate();
      if (tap.peaks.length >= TARGET_TAPS && !tap.doneAt) tap.doneAt = ts;
    }
  }
}

function showLiveRate() {
  const marks = tapMarks.filter((t) => t >= testStart).slice(-5);
  const el = $("liveRate");
  if (marks.length < 3) {
    el.textContent = "";
    el.className = "rate";
    return;
  }
  const rate = (marks.length - 1) / ((marks[marks.length - 1] - marks[0]) / 1000);
  // sans symptôme ≈ 4 tapotements/s dans l'étude ; 98 % des vidéos dépassent 2/s
  el.textContent = `${fmt(rate, 1)} tap/s`;
  el.className = `rate ${rate >= 3 ? "fast" : rate >= 2 ? "mid" : "slow"}`;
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
  cd.textContent = "Vite et grand !";
  frames = [];
  tap = { open: false, peak: 0, peaks: [], doneAt: 0 };
  tapMarks.length = 0;
  $("tapCount").textContent = "0";
  $("liveRate").textContent = "";
  $("liveRate").className = "rate";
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

// ------------------------------------------------------------------ lecture du résultat : note sur 10
// Note sur 10 calculée par le serveur : 10 = geste normal, 0 = très ralenti, recalée sur les notes des neurologues
// (2,5 points = 1 point de leur échelle). Chaque zone = une catégorie des neurologues, centrée sur 10 / 7,5 / 5 / 2,5 / 0.
const ZONE_LABELS = ["Normal", "Minime", "Léger", "Modéré", "Sévère"];
const ZONE_COLORS = ["#1f9d55", "#74b816", "#f2a900", "#e8590c", "#c92a2a"];   // rouge = Sévère seulement
const ZONE_BG = ["#e9f7ef", "#f1f8e4", "#fdf5dc", "#fdeee4", "#fbe1e1"];
const ZONE_MIN10 = [8.75, 6.25, 3.75, 1.25, 0];   // note minimale de chaque zone
const MOMENT_SHORT = { off_matin: "Réveil", pic_on: "+1 h", fin_de_dose: "Avant prise", demande: "Bloqué" };
const DELTA_MIN10 = 1.0;        // écart jugé parlant entre deux tests (provisoire)
let sessionsCache = [];
let gaugeValue = null;
let gaugeAnim = 0;

const pad2 = (n) => String(n).padStart(2, "0");
function todayStr() {
  const d = new Date();   // date locale, comme les horodatages du serveur
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}
const zoneOf10 = (s) => {
  for (let z = 0; z < 4; z++) if (s >= ZONE_MIN10[z]) return z;
  return 4;
};
const zoneTop10 = (z) => (z === 0 ? 10 : ZONE_MIN10[z - 1]);

function drawGauge(target) {
  cancelAnimationFrame(gaugeAnim);
  gaugeValue = target;
  const t0 = performance.now();
  const step = (now) => {
    const k = Math.min((now - t0) / 1000, 1);
    // l'aiguille part de 10 (normal) et descend jusqu'à la note : une mauvaise note « tombe »
    renderGauge(target == null ? null : 10 - (10 - target) * (1 - Math.pow(1 - k, 3)));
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
  const thick = 26 * r;
  const cy = H - 20 * r;
  const R = Math.min(W / 2 - thick, cy - thick / 2 - 2 * r);
  const cx = W / 2;
  const ang = (s) => Math.PI + (Math.min(Math.max(s, 0), 10) / 10) * Math.PI;   // 0 à gauche, 10 à droite
  const current = v == null ? null : zoneOf10(v);
  ctx.lineWidth = thick;
  ctx.lineCap = "butt";   // sinon l'arrondi de l'aiguille de l'image précédente déborde sur les segments
  for (let z = 0; z < 5; z++) {
    ctx.strokeStyle = ZONE_COLORS[z];
    ctx.globalAlpha = current == null || current === z ? 1 : 0.28;
    ctx.beginPath();
    ctx.arc(cx, cy, R, ang(ZONE_MIN10[z]) + 0.012, ang(zoneTop10(z)) - 0.012);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  ctx.fillStyle = "#5d6679";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `600 ${11 * r}px system-ui`;
  for (let s = 0; s <= 10; s += 2) {   // graduations à l'intérieur de l'arc
    const a = ang(s);
    ctx.fillText(String(s), cx + Math.cos(a) * (R - thick / 2 - 12 * r), cy + Math.sin(a) * (R - thick / 2 - 12 * r));
  }
  ctx.font = `700 ${12 * r}px system-ui`;
  ctx.fillStyle = ZONE_COLORS[4];
  ctx.fillText("ralenti", cx - R, cy + 14 * r);
  ctx.fillStyle = ZONE_COLORS[0];
  ctx.fillText("normal", cx + R, cy + 14 * r);
  if (v == null) return;
  const a = ang(v);
  ctx.strokeStyle = "#15203a";
  ctx.lineWidth = 6 * r;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.lineTo(cx + Math.cos(a) * (R + thick / 2 - 2 * r), cy + Math.sin(a) * (R + thick / 2 - 2 * r));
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
  const big = $("bigScore");
  verdict.className = "verdict";
  big.className = "big-score";
  $("resHand").textContent = HAND_FR[r.hand] ?? HAND_FR[hand];
  const err = $("resultError");
  if (!r.ok) {
    drawGauge(null);
    $("score10").textContent = "–";
    verdict.textContent = "Test à refaire";
    $("verdictText").textContent = "";
    $("scoreValue").textContent = "–";
    err.hidden = false;
    err.textContent = `Test non exploitable : ${r.error}. Recommencez avec la main bien visible et 10 tapotements amples.`;
    $("metrics").innerHTML = "";
    $("delta").hidden = true;
    $("factorsBox").hidden = true;
    drawBars([]);
  } else {
    err.hidden = true;
    const z = zoneOf10(r.score10);
    for (const el of [card, verdict, big]) el.classList.add(`z${z}`);
    $("score10").textContent = fmt(r.score10, 1);
    verdict.textContent = ZONE_LABELS[z];
    $("verdictText").textContent = r.zone_text ?? "";
    $("scoreValue").textContent = `${fmt(r.severity, 2)} / 4`;
    drawGauge(r.score10);
    showDelta(r, prev);
    const factors = r.factors ?? [];
    $("factorsBox").hidden = false;
    $("factors").innerHTML = factors.length
      ? factors.slice(0, 3).map((f) => `<li>${f}</li>`).join("")
      : '<li class="good">Geste rapide, ample et régulier</li>';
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
  if (!prev || prev.score10 == null) {
    el.hidden = true;
    return;
  }
  const d = r.score10 - prev.score10;   // positif = mieux
  const z0 = zoneOf10(prev.score10);
  const z1 = zoneOf10(r.score10);
  const at = prev.timestamp.slice(11, 16);
  const pts = `${d > 0 ? "+" : "−"}${fmt(Math.abs(d), 1)} pt${Math.abs(d) >= 2 ? "s" : ""}`;
  let cls = "same";
  let txt = `= Stable depuis ${at} (${fmt(prev.score10, 1)} → ${fmt(r.score10, 1)})`;
  if (d <= -DELTA_MIN10 || (z1 > z0 && d <= -0.5)) {
    cls = "worse";
    txt = `▼ ${pts} depuis ${at} · ${ZONE_LABELS[z0]} → ${ZONE_LABELS[z1]}`;
  } else if (d >= DELTA_MIN10 || (z1 < z0 && d >= 0.5)) {
    cls = "better";
    txt = `▲ ${pts} depuis ${at} · ${ZONE_LABELS[z0]} → ${ZONE_LABELS[z1]}`;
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
  const y = (s) => padT + (1 - Math.min(Math.max(s, 0), 10) / 10) * (H - padT - padB);   // 10 en haut
  ctx.font = `600 ${11 * r}px system-ui`;
  ctx.textBaseline = "middle";
  for (let z = 0; z < 5; z++) {
    const y0 = y(zoneTop10(z));
    const y1 = y(ZONE_MIN10[z]);
    ctx.fillStyle = ZONE_BG[z];
    ctx.fillRect(padL, y0, W - padL - padR, y1 - y0);
    ctx.fillStyle = ZONE_COLORS[z];
    ctx.textAlign = "right";
    ctx.fillText(ZONE_LABELS[z], padL - 6 * r, (y0 + y1) / 2);
  }
  const pts = sessionsCache
    .filter((s) => s.ok && s.score10 != null && s.hand === hand && s.timestamp?.startsWith(todayStr()))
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
  pts.forEach((p, i) => (i ? ctx.lineTo(x(i), y(p.score10)) : ctx.moveTo(x(i), y(p.score10))));
  ctx.stroke();
  pts.forEach((p, i) => {
    const px = x(i);
    const py = y(p.score10);
    ctx.fillStyle = ZONE_COLORS[zoneOf10(p.score10)];
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = 2.5 * r;
    ctx.beginPath();
    ctx.arc(px, py, 8 * r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.textAlign = "center";
    ctx.fillStyle = "#15203a";
    ctx.font = `700 ${11 * r}px system-ui`;
    ctx.fillText(fmt(p.score10, 1), px, py < padT + 18 * r ? py + 16 * r : py - 15 * r);
    ctx.font = `600 ${11 * r}px system-ui`;
    ctx.fillText(p.timestamp.slice(11, 16), px, H - padB + 11 * r);
    ctx.fillStyle = "#5d6679";
    ctx.font = `${10 * r}px system-ui`;
    ctx.fillText(MOMENT_SHORT[p.context?.moment] ?? "", px, H - padB + 25 * r);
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
    ? rows.map((r) => {
      const z = r.ok && r.score10 != null ? zoneOf10(r.score10) : null;
      const cell = z == null ? '<span class="muted">refusé</span>'
        : `<span class="pill s${z}">${fmt(r.score10, 1)}/10</span> ${ZONE_LABELS[z]}`;
      return `<tr><td>${r.timestamp.slice(11, 16)}</td><td>${HAND_FR[r.hand] ?? "–"}</td>`
        + `<td>${MOMENTS[r.context?.moment] ?? "–"}</td><td>${cell}</td></tr>`;
    }).join("")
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
loadHistory();
init();
