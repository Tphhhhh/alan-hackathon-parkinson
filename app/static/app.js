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
  ["frequency_median_denoised", "Rythme", "tap/s", 1],
  ["amplitude_median_denoised", "Ouverture médiane", "°", 0],
  ["speed_median_denoised", "Vitesse des doigts", "°/s", 0],
  ["amplitude_decrement_last_to_first_half_denoised", "Baisse d'ouverture", "°", 0],
  ["numInterruptions_denoised", "Pauses", "", 0],
  ["maxFreezeDuration_denoised", "Plus long arrêt", "s", 1],
];

let landmarker = null;
let drawer = null;
const PLAN = ["right", "left"];  // MDS-UPDRS 3.4 : une note par main, droite puis gauche
let hand = PLAN[0];             // main suivie en ce moment
let meal = false;
let state = "idle";             // idle | countdown | recording | scoring | between | done
let seance = null;              // { id, startedAt, context, results: { right, left }, step }
let frames = [];
let testStart = 0;
let elapsedTimer = 0;
let tap = null;
let lastTs = -1;
let lastHands = [];
let lastPinch = null; // {x, y, t, v} en pixels

// ---- Mode démo : la caméra fait semblant d'être le capteur passif ----
let demoTimer = null;
function runDemo() {
  const ov = document.getElementById("demoOverlay");
  const ph = document.getElementById("demoPhase");
  const st = document.getElementById("demoStats");
  const al = document.getElementById("demoAlert");
  ov.hidden = false; al.hidden = true;
  ph.textContent = "① Mouvement détecté — suivi du membre…";
  let phase = 1;
  clearInterval(demoTimer);
  demoTimer = setInterval(() => {
    if (lastPinch) st.textContent = `x ${Math.round(lastPinch.x)} · y ${Math.round(lastPinch.y)} · v ${Math.round(lastPinch.v)} px/s`;
    if (phase === 1 && lastPinch && lastPinch.v > 30) { phase = 2; ph.textContent = "② Ralentissement — phase OFF détectée…"; }
    else if (phase === 2) {
      phase = 3; ph.textContent = "③ Crise en cours…";
      al.hidden = false;
      clearInterval(demoTimer);
      setTimeout(() => { ov.hidden = true; }, 6000);
    }
  }, 700);
  setTimeout(() => { if (phase === 1) { phase = 2; ph.textContent = "② Ralentissement — phase OFF détectée…"; } }, 4000);
}
document.getElementById("demoBtn")?.addEventListener("click", runDemo);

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
    const hint = $("hint");
    hint.className = "hint warn";
    const why = e?.name === "NotAllowedError"
      ? "accès refusé : autorisez la caméra dans les réglages du navigateur (icône cadenas de la barre d'adresse)"
      : e?.name === "NotFoundError"
        ? "aucune caméra détectée sur cet appareil"
        : e.message;
    hint.textContent = `Caméra indisponible : ${why} `;
    const retry = document.createElement("button");
    retry.type = "button";
    retry.className = "link";
    retry.textContent = "Réessayer";
    retry.addEventListener("click", () => {
      hint.textContent = "Nouvelle tentative…";
      init();
    });
    hint.append(retry);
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
  if (sel) {
    const mx = (sel.raw[4].x + sel.raw[8].x) / 2 * W;
    const my = (sel.raw[4].y + sel.raw[8].y) / 2 * H;
    let v = 0;
    if (lastPinch) {
      const dt = (ts - lastPinch.t) / 1000;
      if (dt > 0) v = Math.hypot(mx - lastPinch.x, my - lastPinch.y) / dt;
    }
    lastPinch = { x: mx, y: my, t: ts, v };
  } else lastPinch = null;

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
  } else if (state === "idle" || state === "between" || state === "done") {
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
      $("tapCount").textContent = Math.min(tap.peaks.length, TARGET_TAPS);   // plafonné : pas de « 11 / 10 » pendant le délai de fin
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
  if (lastPinch) {
    const x = Math.round(lastPinch.x), y = Math.round(lastPinch.y), v = Math.round(lastPinch.v);
    octx.font = "600 22px Geist, system-ui, sans-serif";
    octx.fillStyle = "rgba(0,0,0,0.55)";
    octx.fillText(`x:${x}  y:${y}  v:${v}px/s`, 14, 34);
    octx.fillStyle = "#fff";
    octx.fillText(`x:${x}  y:${y}  v:${v}px/s`, 12, 32);
    const hud = document.getElementById("xy");
    if (hud) hud.textContent = `x ${x} · y ${y} · vitesse ${v} px/s`;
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
  // valeur courante en haut à droite (dernier angle mesuré, même si la courbe est hors fenêtre)
  for (let i = curvePts.length - 1; i >= 0; i--) {
    if (curvePts[i].a == null) continue;
    cctx.fillStyle = "#2e63e8";
    cctx.textAlign = "right";
    cctx.font = `700 ${11 * r}px system-ui`;
    cctx.fillText(`${Math.round(Math.min(curvePts[i].a, 90))}°`, W - 4 * r, 12 * r);
    cctx.textAlign = "start";
    break;
  }
  cctx.strokeStyle = "rgba(46,99,232,0.35)";
  for (const t of tapMarks) {
    cctx.beginPath();
    cctx.moveTo(xOf(t), 0);
    cctx.lineTo(xOf(t), H);
    cctx.stroke();
  }
  // remplissage translucide sous la courbe (par segment, pour ne pas recoller les trous de détection)
  const segs = [];
  let cur = [];
  for (const p of curvePts) {
    if (p.a == null) {
      if (cur.length > 1) segs.push(cur);
      cur = [];
      continue;
    }
    cur.push([xOf(p.t), yOf(p.a)]);
  }
  if (cur.length > 1) segs.push(cur);
  cctx.fillStyle = "rgba(46, 99, 232, 0.10)";
  for (const seg of segs) {
    cctx.beginPath();
    cctx.moveTo(seg[0][0], H);
    for (const [px, py] of seg) cctx.lineTo(px, py);
    cctx.lineTo(seg[seg.length - 1][0], H);
    cctx.closePath();
    cctx.fill();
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

const lastTaps = { right: [], left: [] };
function drawBars(handKey, taps) {
  lastTaps[handKey] = taps || [];
  const c = $(`bars-${handKey}`);
  const ctx = c.getContext("2d");
  const r = sizeCanvas(c);
  const W = c.width;
  const H = c.height;
  ctx.clearRect(0, 0, W, H);
  if (!taps?.length) {
    ctx.fillStyle = "#8a93a6";
    ctx.font = `${11 * r}px system-ui`;
    ctx.textBaseline = "middle";
    ctx.fillText("—", 4 * r, H / 2);
    return;
  }
  const max = Math.max(60, ...taps.map((t) => t.amplitude));
  const gap = 5 * r;
  const bw = (W - gap * (taps.length - 1)) / taps.length;
  const yBase = H - 3 * r;   // les barres reposent sur une ligne de base visible (et non sur le bord du canevas)
  ctx.strokeStyle = "#d5dae5";
  ctx.lineWidth = r;
  ctx.beginPath();
  ctx.moveTo(0, yBase);
  ctx.lineTo(W, yBase);
  ctx.stroke();
  taps.forEach((t, k) => {
    const h = (t.amplitude / max) * (yBase - 16 * r);
    ctx.fillStyle = HAND_COLORS[handKey];
    ctx.fillRect(k * (bw + gap), yBase - h, bw, h);
    ctx.fillStyle = "#5d6679";
    ctx.font = `${10 * r}px system-ui`;
    ctx.textAlign = "center";
    ctx.fillText(`${Math.round(t.amplitude)}°`, k * (bw + gap) + bw / 2, yBase - h - 3 * r);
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

// ------------------------------------------------------------------ séance : main droite puis main gauche
const HAND_COLORS = { right: "#15203a", left: "#7048e8" };
const HAND_LETTER = { right: "D", left: "G" };
const HAND_TITLE = { right: "Main droite", left: "Main gauche" };
const ASYM_MIN10 = 1.5;         // écart entre les deux mains jugé net (provisoire, à caler sur la répétabilité)

function newSeance() {
  if (!landmarker || ["countdown", "recording", "scoring"].includes(state)) return;
  const d = new Date();
  seance = {
    id: `s${d.getTime()}`,
    startedAt: d,
    context: { moment: $("moment").value, last_dose: $("lastDose").value || null, meal_last_hour: meal },
    results: {},
    step: 0,
  };
  hand = PLAN[0];
  $("setup").hidden = true;
  $("result").hidden = true;
  $("stepCard").hidden = false;
  startTest();
}

function renderSteps() {
  $("steps").innerHTML = PLAN.map((h, i) => {
    const r = seance.results[h];
    let cls = "";
    let st = "à faire";
    if (r?.ok) {
      cls = "done";
      st = `<span class="pill s${zoneOf10(r.score10)}">${fmt(r.score10, 1)}/10</span>`;
    } else if (r) {
      cls = "failed";
      st = "à refaire";
    }
    if (h === hand && !r?.ok) {
      cls += " current";
      if (state === "recording" || state === "countdown") st = "en cours…";
      else if (state === "scoring") st = "analyse…";
      else if (r) st = `à refaire : ${r.error}`;
    }
    return `<li class="${cls}"><span class="num">${i + 1}</span><span class="what">${HAND_TITLE[h]}</span><span class="state">${st}</span></li>`;
  }).join("");
  const busy = ["countdown", "recording", "scoring"].includes(state);
  $("next").hidden = busy;
  $("next").textContent = `Lancer la ${HAND_TITLE[hand].toLowerCase()}`;
  $("stop").hidden = state !== "recording";
  const prevHand = PLAN[seance.step - 1];
  $("redo").hidden = busy || !prevHand;
  if (prevHand) $("redo").textContent = `Refaire la ${HAND_TITLE[prevHand].toLowerCase()}`;
}

async function startTest() {
  if (["countdown", "recording", "scoring"].includes(state) || !landmarker || !seance) return;
  state = "countdown";
  renderSteps();
  $("hint").hidden = true;
  const cd = $("countdown");
  cd.hidden = false;
  cd.className = "countdown go";
  cd.textContent = HAND_TITLE[hand];
  await sleep(900);
  for (const n of ["3", "2", "1"]) {
    cd.className = "countdown";
    cd.textContent = n;
    await sleep(700);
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
  const chip = $("handChip");
  chip.textContent = HAND_LETTER[hand];
  chip.style.color = HAND_COLORS[hand];
  testStart = lastTs;
  state = "recording";
  clearInterval(elapsedTimer);
  $("elapsed").textContent = "0,0 s";
  elapsedTimer = setInterval(() => {
    $("elapsed").textContent = `${fmt((performance.now() - testStart) / 1000, 1)} s`;
  }, 200);
  renderSteps();
  await sleep(700);
  cd.hidden = true;
}

async function finishTest() {
  if (state !== "recording") return;
  state = "scoring";
  clearInterval(elapsedTimer);
  renderSteps();
  $("countdown").hidden = true;
  $("analysing").hidden = false;
  const body = {
    session_id: seance.id,
    hand,
    mirrored: false,
    width: video.videoWidth,
    height: video.videoHeight,
    frames,
    context: seance.context,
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
  seance.results[hand] = { ...result, hand };
  if (result.ok && seance.step < PLAN.length - 1) {
    seance.step += 1;
    hand = PLAN[seance.step];
    state = "between";
    renderSteps();
  } else if (result.ok) {
    state = "done";
    await loadHistory();
    showSeance(seance);
  } else {
    state = "between";       // on reste sur la même main : bouton « Lancer » = refaire
    renderSteps();
  }
  loadHistory();
}

function redoPrevious() {
  if (!seance || seance.step === 0 || ["countdown", "recording", "scoring"].includes(state)) return;
  seance.step -= 1;
  hand = PLAN[seance.step];
  delete seance.results[hand];
  startTest();
}

function cancelSeance() {
  if (["countdown", "recording", "scoring"].includes(state)) return;
  seance = null;
  state = "idle";
  hand = PLAN[0];
  $("stepCard").hidden = true;
  $("result").hidden = true;
  $("setup").hidden = false;
}

// ------------------------------------------------------------------ lecture : note sur 10, par main
// Note sur 10 calculée par le serveur : 10 = geste normal, 0 = très ralenti, recalée sur les notes des neurologues
// (2,5 points = 1 point de leur échelle). Chaque zone = une catégorie des neurologues, centrée sur 10 / 7,5 / 5 / 2,5 / 0.
const ZONE_LABELS = ["Normal", "Minime", "Léger", "Modéré", "Sévère"];
const ZONE_COLORS = ["#1f9d55", "#74b816", "#f2a900", "#e8590c", "#c92a2a"];   // rouge = Sévère seulement
const ZONE_BG = ["#e9f7ef", "#f1f8e4", "#fdf5dc", "#fdeee4", "#fbe1e1"];
const ZONE_MIN10 = [8.75, 6.25, 3.75, 1.25, 0];   // note minimale de chaque zone
const MOMENT_SHORT = { off_matin: "Réveil", pic_on: "+1 h", fin_de_dose: "Avant prise", demande: "Bloqué" };
const DELTA_MIN10 = 1.0;        // écart jugé parlant entre deux séances (provisoire)
let sessionsCache = [];
let gaugeValues = {};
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

// Regroupe les tests en séances (même session_id) ; une main refaite remplace la précédente.
function groupSeances(rows) {
  const map = new Map();
  for (const r of rows) {
    const key = r.session_id || r.timestamp;
    if (!map.has(key)) map.set(key, { id: key, timestamp: r.timestamp, context: r.context, right: null, left: null });
    const g = map.get(key);
    if (r.hand !== "right" && r.hand !== "left") continue;
    if (r.ok || !g[r.hand]?.ok) g[r.hand] = r;
  }
  return [...map.values()];
}

function previousScore(handKey, excludeId) {
  const seances = groupSeances(sessionsCache).filter((s) => s.id !== excludeId && s.timestamp?.startsWith(todayStr()));
  for (let i = seances.length - 1; i >= 0; i--) {
    const r = seances[i][handKey];
    if (r?.ok && r.score10 != null) return { score10: r.score10, at: seances[i].timestamp.slice(11, 16) };
  }
  return null;
}

function drawGauge(values) {
  cancelAnimationFrame(gaugeAnim);
  gaugeValues = values;
  const t0 = performance.now();
  const step = (now) => {
    const k = Math.min((now - t0) / 1000, 1);
    const e = 1 - Math.pow(1 - k, 3);
    const v = {};
    for (const h of PLAN) if (values[h] != null) v[h] = 10 - (10 - values[h]) * e;   // les aiguilles « tombent » depuis 10
    renderGauge(v);
    if (k < 1) gaugeAnim = requestAnimationFrame(step);
  };
  gaugeAnim = requestAnimationFrame(step);
}

function renderGauge(values) {
  const c = $("gauge");
  const ctx = c.getContext("2d");
  const r = sizeCanvas(c);
  const W = c.width;
  const H = c.height;
  ctx.clearRect(0, 0, W, H);
  const thick = 24 * r;
  const cy = H - 20 * r;
  const R = Math.min(W / 2 - thick - 14 * r, cy - thick / 2 - 26 * r);   // place pour les pastilles D / G
  const cx = W / 2;
  const ang = (s) => Math.PI + (Math.min(Math.max(s, 0), 10) / 10) * Math.PI;   // 0 à gauche, 10 à droite
  const active = new Set(PLAN.filter((h) => values[h] != null).map((h) => zoneOf10(values[h])));
  ctx.lineWidth = thick;
  ctx.lineCap = "butt";
  for (let z = 0; z < 5; z++) {
    ctx.strokeStyle = ZONE_COLORS[z];
    ctx.globalAlpha = !active.size || active.has(z) ? 1 : 0.28;
    ctx.beginPath();
    ctx.arc(cx, cy, R, ang(ZONE_MIN10[z]) + 0.012, ang(zoneTop10(z)) - 0.012);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  ctx.fillStyle = "#5d6679";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `600 ${11 * r}px system-ui`;
  for (let s = 0; s <= 10; s += 2) {
    const a = ang(s);
    ctx.fillText(String(s), cx + Math.cos(a) * (R - thick / 2 - 11 * r), cy + Math.sin(a) * (R - thick / 2 - 11 * r));
  }
  ctx.font = `700 ${12 * r}px system-ui`;
  ctx.fillStyle = ZONE_COLORS[4];
  ctx.fillText("ralenti", cx - R, cy + 14 * r);
  ctx.fillStyle = ZONE_COLORS[0];
  ctx.fillText("normal", cx + R, cy + 14 * r);
  for (const h of PLAN) {
    if (values[h] == null) continue;
    const a = ang(values[h]);
    const tip = R + thick / 2 + 2 * r;
    ctx.strokeStyle = HAND_COLORS[h];
    ctx.lineWidth = 5 * r;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(a) * tip, cy + Math.sin(a) * tip);
    ctx.stroke();
    const lx = cx + Math.cos(a) * (tip + 11 * r);
    const ly = cy + Math.sin(a) * (tip + 11 * r);
    ctx.fillStyle = HAND_COLORS[h];
    ctx.beginPath();
    ctx.arc(lx, ly, 10 * r, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#fff";
    ctx.font = `800 ${11 * r}px system-ui`;
    ctx.fillText(HAND_LETTER[h], lx, ly + 0.5 * r);
  }
  ctx.fillStyle = "#15203a";
  ctx.beginPath();
  ctx.arc(cx, cy, 10 * r, 0, Math.PI * 2);
  ctx.fill();
}

function showSeance(s) {
  $("setup").hidden = true;
  $("stepCard").hidden = true;
  const card = $("result");
  card.hidden = false;
  card.className = "card";
  const t = s.startedAt ? `${pad2(s.startedAt.getHours())}:${pad2(s.startedAt.getMinutes())}` : (s.timestamp ?? "").slice(11, 16);
  $("resTitle").textContent = `Séance de ${t}${s.context?.moment ? ` · ${MOMENTS[s.context.moment]}` : ""}`;
  const res = s.results;
  const zones = {};
  for (const h of PLAN) {
    const r = res[h];
    const tile = $(`tile-${h}`);
    tile.className = "hand-tile";
    const delta = tile.querySelector(".ht-delta");
    delta.className = "ht-delta";
    delta.textContent = "";
    if (!r?.ok) {
      tile.querySelector(".v").textContent = "–";
      tile.querySelector(".ht-zone").textContent = r ? "à refaire" : "non testée";
      continue;
    }
    const z = zoneOf10(r.score10);
    zones[h] = z;
    tile.classList.add(`z${z}`);
    tile.querySelector(".v").textContent = fmt(r.score10, 1);
    tile.querySelector(".ht-zone").textContent = ZONE_LABELS[z];
    const prev = previousScore(h, s.id);
    if (prev) {
      const d = r.score10 - prev.score10;
      const pts = `${d >= 0 ? "+" : "−"}${fmt(Math.abs(d), 1)} pt${Math.abs(d) >= 2 ? "s" : ""}`;
      if (d <= -DELTA_MIN10) {
        delta.classList.add("worse");
        delta.textContent = `▼ ${pts} depuis ${prev.at}`;
      } else if (d >= DELTA_MIN10) {
        delta.classList.add("better");
        delta.textContent = `▲ ${pts} depuis ${prev.at}`;
      } else {
        delta.classList.add("same");
        delta.textContent = `= stable depuis ${prev.at}`;
      }
    }
  }
  const worst = Object.values(zones).length ? Math.max(...Object.values(zones)) : null;
  if (worst != null) card.classList.add(`z${worst}`);
  drawGauge({ right: res.right?.ok ? res.right.score10 : null, left: res.left?.ok ? res.left.score10 : null });

  // asymétrie : Parkinson commence souvent d'un côté, la main la plus touchée suit le mieux les fluctuations
  const asym = $("asym");
  if (res.right?.ok && res.left?.ok) {
    const d = res.right.score10 - res.left.score10;
    const weak = d < 0 ? "right" : "left";
    for (const h of PLAN) $(`tile-${h}`).classList.toggle("worst", Math.abs(d) >= ASYM_MIN10 && h === weak);
    asym.hidden = false;
    if (Math.abs(d) >= ASYM_MIN10) {
      asym.className = "asym warn";
      asym.textContent = `${HAND_TITLE[weak]} plus touchée : ${fmt(Math.abs(d), 1)} points de moins que l'autre`;
    } else {
      asym.className = "asym ok";
      asym.textContent = `Les deux mains sont proches (écart de ${fmt(Math.abs(d), 1)} pt)`;
    }
  } else {
    asym.hidden = true;
  }

  const blocks = PLAN.filter((h) => res[h]?.ok).map((h) => {
    const f = res[h].factors ?? [];
    const items = f.length ? f.slice(0, 2).map((x) => `<li>${x}</li>`).join("") : '<li class="good">Geste rapide, ample et régulier</li>';
    return `<div class="fh">${HAND_TITLE[h]}</div><ul class="factors">${items}</ul>`;
  });
  $("factorsBox").hidden = !blocks.length;
  $("factors").innerHTML = blocks.join("");

  $("mbody").innerHTML = READABLE.map(([k, label, unit, d]) => {
    const cell = (h) => (res[h]?.ok ? `${fmt(res[h].readable[k], d)}${unit ? ` ${unit}` : ""}` : "–");
    return `<tr><td>${label}</td><td>${cell("right")}</td><td>${cell("left")}</td></tr>`;
  }).join("");
  for (const h of PLAN) drawBars(h, res[h]?.ok ? res[h].taps : []);

  const warns = [];
  for (const h of PLAN) {
    const r = res[h];
    if (!r) continue;
    for (const w of r.warnings || []) warns.push(`${HAND_TITLE[h]} : ${w}`);
    if (r.source_fps && r.source_fps < 24) warns.push(`${HAND_TITLE[h]} : caméra lente (${fmt(r.source_fps, 0)} img/s), vitesse moins fiable.`);
  }
  $("warnings").innerHTML = warns.map((w) => `<li>${w}</li>`).join("");
  showExplain(s.id);
  card.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

// Lecture de la séance en langage simple : Claude via la passerelle, ou texte modèle si le serveur n'a pas de clé.
async function showExplain(id) {
  const box = $("explainBox");
  const text = $("explainText");
  box.hidden = false;
  box.className = "explain-box loading";
  $("explainLabel").textContent = "Lecture par Claude";
  text.textContent = "Rédaction en cours…";
  try {
    const resp = await fetch("/api/explain", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ session_id: id }),
    });
    if (!resp.ok) throw new Error(resp.status);
    const out = await resp.json();
    if (seance?.id !== id) return;   // une autre séance a démarré entre-temps
    box.className = `explain-box ${out.source}`;
    $("explainLabel").textContent = out.source === "claude" ? "Lecture par Claude" : "Lecture automatique (sans IA)";
    text.textContent = out.text;
  } catch {
    box.hidden = true;
  }
}

function drawDay() {
  const c = $("day");
  const ctx = c.getContext("2d");
  const r = sizeCanvas(c);
  const W = c.width;
  const H = c.height;
  ctx.clearRect(0, 0, W, H);
  const padL = 62 * r;
  const padR = 30 * r;   // marge à droite pour l'échelle numérique 0–10
  const padT = 18 * r;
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
  // échelle numérique à droite du tracé : les zones sont nommées à gauche, les valeurs absolues se lisent ici
  ctx.textAlign = "right";
  ctx.font = `600 ${10 * r}px system-ui`;
  for (const s of [0, 2.5, 5, 7.5, 10]) {
    const ys = y(s);
    ctx.strokeStyle = "#c6ccd8";
    ctx.lineWidth = r;
    ctx.beginPath();
    ctx.moveTo(W - padR, ys);
    ctx.lineTo(W - padR + 5 * r, ys);
    ctx.stroke();
    ctx.fillStyle = "#8a93a6";
    ctx.fillText(fmt(s, s % 1 ? 1 : 0), W - 4 * r, ys);
  }
  // cadre du tracé : axe vertical gauche + axe horizontal bas (les bandes de zones flottent sinon sans repère)
  ctx.strokeStyle = "#b9c0cf";
  ctx.lineWidth = r;
  ctx.beginPath();
  ctx.moveTo(padL, padT);
  ctx.lineTo(padL, H - padB);
  ctx.lineTo(W - padR, H - padB);
  ctx.stroke();
  // légende
  ctx.textAlign = "left";
  ctx.font = `700 ${11 * r}px system-ui`;
  let lx = W - padR - 136 * r;
  for (const h of PLAN) {
    ctx.strokeStyle = HAND_COLORS[h];
    ctx.lineWidth = 2.5 * r;
    ctx.setLineDash(h === "left" ? [6 * r, 4 * r] : []);
    ctx.beginPath();
    ctx.moveTo(lx, 8 * r);
    ctx.lineTo(lx + 18 * r, 8 * r);
    ctx.stroke();
    ctx.fillStyle = HAND_COLORS[h];
    ctx.fillText(h === "right" ? "Droite" : "Gauche", lx + 22 * r, 8 * r);
    lx += 70 * r;
  }
  ctx.setLineDash([]);

  const seances = groupSeances(sessionsCache)
    .filter((s) => s.timestamp?.startsWith(todayStr()) && (s.right?.ok || s.left?.ok))
    .slice(-8);
  if (!seances.length) {
    ctx.fillStyle = "#5d6679";
    ctx.textAlign = "center";
    ctx.font = `${12 * r}px system-ui`;
    ctx.fillText("Les séances de la journée s'afficheront ici", (padL + W - padR) / 2, (padT + H - padB) / 2);
    return;
  }
  const n = seances.length;
  const x = (i) => (n === 1 ? (padL + W - padR) / 2 : padL + 26 * r + (i * (W - padL - padR - 52 * r)) / (n - 1));
  const showValues = n <= 5;
  const labelEvery = Math.ceil(n / 5);   // heures espacées si beaucoup de séances (évite le chevauchement)
  for (const h of PLAN) {
    ctx.strokeStyle = HAND_COLORS[h];
    ctx.lineWidth = 2.5 * r;
    ctx.setLineDash(h === "left" ? [6 * r, 4 * r] : []);
    ctx.beginPath();
    let pen = false;
    seances.forEach((s, i) => {
      const t = s[h];
      if (!t?.ok) return;
      if (pen) ctx.lineTo(x(i), y(t.score10));
      else ctx.moveTo(x(i), y(t.score10));
      pen = true;
    });
    ctx.stroke();
  }
  ctx.setLineDash([]);
  // moyenne de la journée par main : point de repère horizontal pour situer chaque séance
  for (const h of PLAN) {
    const vals = seances.map((s) => s[h]).filter((t) => t?.ok && t.score10 != null).map((t) => t.score10);
    if (!vals.length) continue;
    const moy = vals.reduce((a, b) => a + b, 0) / vals.length;
    ctx.strokeStyle = HAND_COLORS[h];
    ctx.globalAlpha = 0.5;
    ctx.lineWidth = r;
    ctx.setLineDash([3 * r, 4 * r]);
    ctx.beginPath();
    ctx.moveTo(padL, y(moy));
    ctx.lineTo(W - padR, y(moy));
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
    ctx.fillStyle = HAND_COLORS[h];
    ctx.textAlign = "left";
    ctx.font = `600 ${10 * r}px system-ui`;
    ctx.fillText(`moy. ${fmt(moy, 1)}`, padL + 4 * r, y(moy) - 7 * r);
  }
  seances.forEach((s, i) => {
    for (const h of PLAN) {
      const t = s[h];
      if (!t?.ok) {
        if (t) {   // test refusé : une croix rouge sur l'axe des temps, le trou n'est plus silently ignoré
          ctx.fillStyle = "#c92a2a";
          ctx.textAlign = "center";
          ctx.font = `700 ${10 * r}px system-ui`;
          ctx.fillText("✕", x(i), H - padB);
        }
        continue;
      }
      const px = x(i);
      const py = y(t.score10);
      ctx.fillStyle = ZONE_COLORS[zoneOf10(t.score10)];
      ctx.strokeStyle = HAND_COLORS[h];
      ctx.lineWidth = 2.5 * r;
      ctx.beginPath();
      ctx.arc(px, py, 7 * r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      if (i === n - 1) {   // la séance la plus récente est cerclée : on la repère vite
        ctx.strokeStyle = "#15203a";
        ctx.lineWidth = 1.5 * r;
        ctx.beginPath();
        ctx.arc(px, py, 10.5 * r, 0, Math.PI * 2);
        ctx.stroke();
      }
      if (showValues || i === n - 1) {   // même avec beaucoup de séances, la plus récente garde sa valeur affichée
        const other = s[h === "right" ? "left" : "right"];
        let above = !other?.ok || t.score10 >= other.score10;
        // scores quasi identiques : les deux étiquettes sinon au même endroit — on les sépare (haut/bas)
        if (other?.ok && Math.abs(t.score10 - other.score10) < 0.5) above = h === "right";
        ctx.fillStyle = HAND_COLORS[h];
        ctx.textAlign = "center";
        ctx.font = `700 ${11 * r}px system-ui`;
        ctx.fillText(fmt(t.score10, 1), px + 16 * r, above ? py - 9 * r : py + 11 * r);
      }
    }
    if (i % labelEvery === 0 || i === n - 1) {   // dernière séance toujours étiquetée
      ctx.textAlign = "center";
      ctx.fillStyle = "#15203a";
      ctx.font = `600 ${11 * r}px system-ui`;
      ctx.fillText(s.timestamp.slice(11, 16), x(i), H - padB + 11 * r);
      ctx.fillStyle = "#5d6679";
      ctx.font = `${10 * r}px system-ui`;
      ctx.fillText(MOMENT_SHORT[s.context?.moment] ?? "", x(i), H - padB + 25 * r);
    }
  });
}

async function loadHistory() {
  try {
    sessionsCache = await (await fetch("/api/sessions")).json();
  } catch {
    return;
  }
  const seances = groupSeances(sessionsCache).filter((s) => s.timestamp?.startsWith(todayStr())).reverse();
  const cell = (t) => {
    if (!t) return '<span class="muted">–</span>';
    if (!t.ok || t.score10 == null) return '<span class="muted">refusé</span>';
    const z = zoneOf10(t.score10);
    return `<span class="pill s${z}">${fmt(t.score10, 1)}</span> ${ZONE_LABELS[z]}`;
  };
  $("historyBody").innerHTML = seances.length
    ? seances.map((s) => `<tr><td>${s.timestamp.slice(11, 16)}</td><td>${MOMENT_SHORT[s.context?.moment] ?? "–"}</td>`
      + `<td>${cell(s.right)}</td><td>${cell(s.left)}</td></tr>`).join("")
    : '<tr><td colspan="4" class="muted">Aucune séance pour l\'instant</td></tr>';
  drawDay();
}

const sleep = (ms) => new Promise((res) => setTimeout(res, ms));

// Repli quand l'API clipboard est indisponible (page servie en http, hors localhost)
function copyFallback(text) {
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.setAttribute("readonly", "");
  ta.style.position = "fixed";
  ta.style.opacity = "0";
  document.body.append(ta);
  ta.select();
  try {
    if (!document.execCommand("copy")) throw new Error("execCommand a renvoyé false");
  } finally {
    ta.remove();
  }
}

// ------------------------------------------------------------------ interface
function bindSeg(id, attr, onPick) {
  $(id).addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b || state === "recording" || state === "countdown") return;
    for (const x of $(id).querySelectorAll("button")) x.setAttribute("aria-pressed", String(x === b));
    onPick(b.dataset[attr]);
  });
}
bindSeg("mealSeg", "meal", (v) => (meal = v === "true"));
$("start").addEventListener("click", newSeance);
$("again").addEventListener("click", () => {
  cancelSeance();
  newSeance();
});
$("next").addEventListener("click", startTest);
$("stop").addEventListener("click", finishTest);
$("redo").addEventListener("click", redoPrevious);
$("cancel").addEventListener("click", cancelSeance);
$("clear").addEventListener("click", async () => {
  await fetch("/api/sessions", { method: "DELETE" });
  loadHistory();
});
$("copy").addEventListener("click", async () => {
  const btn = $("copy");
  if (!seance) return;
  const t = seance.startedAt ? `${pad2(seance.startedAt.getHours())}:${pad2(seance.startedAt.getMinutes())}` : "";
  const lines = [`Test de tapotement — séance du ${todayStr()}${t ? ` à ${t}` : ""}`];
  if (seance.context?.moment) lines.push(`Moment : ${MOMENTS[seance.context.moment]}`);
  for (const h of PLAN) {
    const r = seance.results[h];
    lines.push(!r?.ok
      ? `${HAND_TITLE[h]} : non mesurée`
      : `${HAND_TITLE[h]} : ${fmt(r.score10, 1)}/10 (${ZONE_LABELS[zoneOf10(r.score10)]})`);
  }
  const text = lines.join("\n");
  try {
    if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(text);
    else copyFallback(text);   // contexte non sécurisé (http) : navigator.clipboard est absent
    btn.textContent = "Résumé copié ✓";
  } catch {
    btn.textContent = "Copie impossible";
  }
  setTimeout(() => (btn.textContent = "Copier le résumé"), 2000);
});
document.addEventListener("keydown", (e) => {
  // on ignore les champs ET les boutons : un bouton focalisé active déjà son propre clic avec Espace
  if (e.code !== "Space" || e.target.matches("input, select, textarea, button")) return;
  e.preventDefault();
  if (state === "recording") finishTest();
  else if (state === "between") startTest();
  else if (state === "idle") newSeance();
  else if (state === "done") {
    cancelSeance();
    newSeance();
  }
});
window.addEventListener("resize", () => {
  for (const h of PLAN) drawBars(h, lastTaps[h]);
  drawDay();
  if (!$("result").hidden) renderGauge(gaugeValues);
});

const now = new Date();
$("lastDose").value = `${pad2(now.getHours())}:${pad2(now.getMinutes())}`;
if (location.hash === "#debug") window.__debug = { showSeance, groupSeances, drawDay };  // répétitions
loadHistory();
init();
