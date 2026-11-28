/* Rainet ML, browser port of the team's pipeline (github.com/Tphhhhh/alan-hackathon-parkinson):
   capture.py (angle, 30 fps resampling, idle crop) + Rochester feature_extraction.py (22 features used)
   + LightGBM severity model (severity_model.joblib, exported to model.json). */
(function (root) {
  const NF = -1;
  const WRIST = 0, THUMB_CMC = 1, THUMB_TIP = 4, INDEX_TIP = 8;

  function angleAndWrist(pts, width, height) {
    const px = i => [Math.trunc(pts[i].x * width), Math.trunc(pts[i].y * height)];
    const [wx, wy] = px(WRIST), [tx, ty] = px(THUMB_TIP), [ix, iy] = px(INDEX_TIP), [cx, cy] = px(THUMB_CMC);
    const wt = [tx - wx, ty - wy], wi = [ix - wx, iy - wy];
    const norm = Math.hypot(wt[0], wt[1]) * Math.hypot(wi[0], wi[1]);
    const wn = Math.hypot(wx - cx, wy - cy);
    if (norm === 0 || wn === 0) return null;
    const c = Math.min((wt[0] * wi[0] + wt[1] * wi[1]) / norm, 1);
    return [Math.acos(c) * 180 / Math.PI, [wx / wn, wy / wn]];
  }

  // frames: [{t: seconds, pts: landmarks|null}], w/h: video size
  function liveInput(frames, width, height, fps = 30, maxGap = 0.12) {
    const t = frames.map(f => f.t - frames[0].t);
    const D = [], W = [];
    for (const f of frames) {
      const r = f.pts ? angleAndWrist(f.pts, width, height) : null;
      if (r) { D.push(r[0]); W.push(r[1]); } else { D.push(NF); W.push([NF, NF]); }
    }
    const valid = D.map(v => v !== NF);
    const Dout = [], Wout = [];
    const n = t.length; let j = 0;
    for (let g = 0; g <= t[n - 1] + 1e-9; g += 1 / fps) {
      while (j < n && t[j] < g - 1e-9) j++;
      let i0, i1;
      if (j < n && Math.abs(t[j] - g) < 1e-9) i0 = i1 = j; else { i0 = Math.max(j - 1, 0); i1 = Math.min(j, n - 1); }
      if (valid[i0] && valid[i1] && t[i1] - t[i0] <= maxGap) {
        const a = i1 === i0 ? 0 : (g - t[i0]) / (t[i1] - t[i0]);
        Dout.push(D[i0] + a * (D[i1] - D[i0]));
        Wout.push([W[i0][0] + a * (W[i1][0] - W[i0][0]), W[i0][1] + a * (W[i1][1] - W[i0][1])]);
      } else { Dout.push(NF); Wout.push([NF, NF]); }
    }
    const det = Dout.filter(v => v !== NF).length / Math.max(Dout.length, 1);
    cropIdle(Dout, Wout, fps);
    return { D_raw: Dout, W_raw: Wout, num_frames: Dout.length, duration: Dout.length / fps, detection_rate: det };
  }

  function cropIdle(D, W, fps, before = 0.4, after = 0.6) {
    const vals = D.filter(v => v !== NF);
    if (vals.length < 10) return;
    const top = pct(vals, 90), thr = 10 + 0.3 * Math.max(top - 10, 0);
    const idx = []; D.forEach((v, i) => { if (v !== NF && v > thr) idx.push(i); });
    if (!idx.length) return;
    const start = Math.max(0, idx[0] - Math.trunc(before * fps));
    const end = Math.min(D.length, idx[idx.length - 1] + Math.trunc(after * fps) + 1);
    for (let i = 0; i < D.length; i++) if (i < start || i >= end) { D[i] = NF; W[i] = [NF, NF]; }
  }

  // ---------- numeric helpers (numpy / scipy semantics) ----------
  const sum = a => a.reduce((s, v) => s + v, 0);
  const mean = a => sum(a) / a.length;
  const vari = a => { const m = mean(a); return mean(a.map(v => (v - m) ** 2)); };
  function pct(a, q) {
    const s = [...a].sort((x, y) => x - y), h = (s.length - 1) * q / 100, lo = Math.floor(h), hi = Math.ceil(h);
    return s[lo] + (s[hi] - s[lo]) * (h - lo);
  }
  const median = a => pct(a, 50);
  const iqr = a => pct(a, 75) - pct(a, 25);
  const stats = a => ({ median: median(a), quartile_range: iqr(a), min: Math.min(...a), max: Math.max(...a) });
  function lrFit(x, y) {
    const mx = mean(x), my = mean(y);
    let sxy = 0, sxx = 0; for (let i = 0; i < x.length; i++) { sxy += (x[i] - mx) * (y[i] - my); sxx += (x[i] - mx) ** 2; }
    const slope = sxx ? sxy / sxx : 0, b = my - slope * mx;
    let ssr = 0, sst = 0; for (let i = 0; i < x.length; i++) { ssr += (y[i] - (slope * x[i] + b)) ** 2; sst += (y[i] - my) ** 2; }
    return { r2: sst ? 1 - ssr / sst : (ssr ? 0 : 1), slope };
  }

  function findPeaks(x, distance, height) {
    let peaks = [];
    let i = 1; const n = x.length;
    while (i < n - 1) {
      if (x[i - 1] < x[i]) {
        let ia = i + 1; while (ia < n - 1 && x[ia] === x[i]) ia++;
        if (x[ia] < x[i]) { peaks.push(Math.floor((i + ia - 1) / 2)); i = ia; }
      }
      i++;
    }
    if (height !== undefined) peaks = peaks.filter(p => x[p] >= height);
    if (distance > 1 && peaks.length > 1) {
      const keep = peaks.map(() => true);
      const order = peaks.map((p, k) => k).sort((a, b) => x[peaks[a]] - x[peaks[b]] || a - b);
      for (let o = order.length - 1; o >= 0; o--) {
        const j = order[o]; if (!keep[j]) continue;
        for (let k = j - 1; k >= 0 && peaks[j] - peaks[k] < distance; k--) keep[k] = false;
        for (let k = j + 1; k < peaks.length && peaks[k] - peaks[j] < distance; k++) keep[k] = false;
      }
      peaks = peaks.filter((p, k) => keep[k]);
    }
    return peaks;
  }

  function customPeaks(D, distance) {
    let peaks = findPeaks(D, distance);
    const n = peaks.length;
    const mid = peaks.slice(Math.floor((n - 1) / 4), Math.floor(3 * (n - 1) / 4)).map(p => D[p]);
    if (!mid.length) throw new Error('too few taps');
    const height = Math.trunc(Math.floor(pct(mid, 80) / 2));
    return findPeaks(D, distance, height);
  }

  function denoise(D0) {
    const D = [...D0], n = D.length;
    const Y = D.map(v => (v !== NF ? v : NaN));
    // fill interior gaps (pandas polynomial order 3; linear here, gaps are a few frames at most)
    let last = -1;
    for (let i = 0; i < n; i++) if (!isNaN(Y[i])) {
      if (last >= 0 && i - last > 1) for (let k = last + 1; k < i; k++) Y[k] = Y[last] + (Y[i] - Y[last]) * (k - last) / (i - last);
      last = i;
    }
    for (let i = 0; i < n; i++) if (Y[i] < 0) Y[i] = NF;
    for (let i = 0; i < n; i++) {
      if (D[i] !== NF) continue;
      let before = i >= 3 ? D.slice(i - 3, i - 1) : D.slice(0, i - 1 < 0 ? n - 1 : i - 1);
      while (before.length < 3 && i < 3 && i - 1 >= 0) before = [NF, ...before];
      let after = i < n - 3 ? D.slice(i + 1, i + 3) : D.slice(i + 1);
      if (!(i < n - 3)) while (after.length < 3) after = [...after, NF];
      const vals = [...before, NF, ...after];
      if (vals.filter(v => v === NF).length <= 3) { D[i] = Y[i]; if (isNaN(D[i])) D[i] = NF; }
    }
    return D;
  }

  function dft(x) {
    const n = x.length, out = new Float64Array(n);
    for (let k = 0; k < n; k++) {
      let re = 0, im = 0; const w = -2 * Math.PI * k / n;
      for (let t = 0; t < n; t++) { re += x[t] * Math.cos(w * t); im += x[t] * Math.sin(w * t); }
      out[k] = re * re + im * im;
    }
    return out;
  }
  function aperiodicity(sig) {
    const p = dft(sig), s = sum(p); let e = 0;
    for (const v of p) { const q = v / s; e -= q * Math.log(q); }
    return e;
  }
  function maxFreeze(speed, pfd) {
    let t = 0, tm = 0;
    for (const s of speed) { if (Math.abs(s) <= 50) t++; else { if (t > tm) tm = t; t = 0; } }
    return tm * pfd;
  }
  function interruptions(speed, pfd) {
    let t = 0, n = 0;
    for (const s of speed) { if (Math.abs(s) <= 50) t++; else { if (t * pfd >= 0.2) n++; t = 0; } }
    return n;
  }

  function features(data) {
    const pfd = data.duration / data.num_frames;
    // interpolation_and_denoise
    const Dd = denoise(data.D_raw);
    let ff = NF, lf = NF, mf = -1, ml = -1, mn = 0;
    for (let i = 0; i < Dd.length; i++) {
      if (Dd[i] !== NF) { if (ff === NF) ff = i; else { lf = i; if (lf - ff + 1 > mn) { mn = lf - ff + 1; mf = ff; ml = lf; } } }
      else { ff = NF; lf = NF; }
    }
    if (mf < 0) throw new Error('hand not found');
    const D = Dd.slice(mf, ml + 1), Wd = data.W_raw.slice(mf, ml + 1);
    // peak_detection
    const dmin = Math.trunc(0.15 / pfd);
    const pk = customPeaks(D, dmin);
    const P = [pk[0]];
    for (let i = 0; i < pk.length - 1; i++) {
      let m = 180; for (let j = pk[i]; j < pk[i + 1]; j++) if (D[j] < m) m = D[j];
      if (m < 10) P.push(pk[i + 1]);
    }
    if (P.length < 4) throw new Error('too few taps');
    const Pt = P.slice(1, -1).map(p => p - P[1]);
    const T = D.slice(P[1], P[P.length - 2] + 1), Wt = Wd.slice(P[1], P[P.length - 2] + 1);
    const per = a => a.slice(1).map((p, i) => (p - a[i]) * pfd);
    const perD = per(P), perT = per(Pt);
    const spd = a => a.slice(1).map((v, i) => (v - a[i]) / pfd);
    const sD = spd(D), sT = spd(T);
    const fD = perD.map(v => 1 / v), fT = perT.map(v => 1 / v);
    const ampD = P.map(p => D[p]), ampT = Pt.map(p => T[p]);
    const mx = [], my = [];
    for (let i = 1; i < Wt.length; i++) {
      const [x1, y1] = Wt[i], [x0, y0] = Wt[i - 1];
      if (x1 === NF || x0 === NF) { mx.push(0); my.push(0); } else { mx.push(Math.abs((x1 - x0) / pfd)); my.push(Math.abs((y1 - y0) / pfd)); }
    }
    const lrT = lrFit(perT.map((_, i) => i), fT), lrD = lrFit(perD.map((_, i) => i), fD);
    const decT = lrFit(Pt, ampT.map(v => -v));
    const F = {
      wrist_mvmnt_x_median: median(mx),
      aperiodicity_trimmed: aperiodicity(T),
      aperiodicity_denoised: aperiodicity(D),
      wrist_mvmnt_y_max: Math.max(...my),
      maxFreezeDuration_trimmed: maxFreeze(sT, pfd),
      maxFreezeDuration_denoised: maxFreeze(sD, pfd),
      periodVarianceNorm_trimmed: vari(perT) / Math.max(...perT),
      periodVarianceNorm_denoised: vari(perD) / Math.max(...perD),
      frequency_lr_fitness_r2_trimmed: lrT.r2,
      frequency_lr_slope_trimmed: lrT.slope,
      amplitude_quartile_range_denoised: iqr(ampD),
      amplitude_median_denoised: median(ampD),
      frequency_quartile_range_denoised: iqr(fD),
      frequency_lr_fitness_r2_denoised: lrD.r2,
      period_min_denoised: Math.min(...perD),
      period_quartile_range_trimmed: iqr(perT),
      amplitude_max_denoised: Math.max(...ampD),
      speed_median_trimmed: median(sT.map(Math.abs)),
      speed_min_trimmed: Math.min(...sT.map(Math.abs)),
      speed_quartile_range_denoised: iqr(sD.map(Math.abs)),
      amplitude_decrement_slope_trimmed: decT.slope,
      amplitude_decrement_end_to_mean_denoised: mean(ampD) - ampD[ampD.length - 1],
      frequency_median_denoised: median(fD),
      speed_median_denoised: median(sD.map(Math.abs)),
      num_peaks_denoised: P.length,
      numInterruptions_denoised: interruptions(sD, pfd),
    };
    return F;
  }

  function predict(model, F) {
    let s = 0;
    const x = model.features.map((f, i) => { const v = (F[f] - model.mean[i]) / model.scale[i]; return isFinite(v) ? v : 0; });
    for (const t of model.trees) {
      let n = t;
      while (Array.isArray(n)) n = x[n[0]] <= n[1] ? n[3] : n[4];
      s += n;
    }
    return s;
  }

  const ZONES = ['Normal', 'Minime', 'Léger', 'Modéré', 'Sévère'];
  function score(model, data) {
    if (data.detection_rate !== undefined && data.detection_rate < 0.5) return { ok: false, error: 'main' };
    let F; try { F = features(data); } catch (e) { return { ok: false, error: 'signal' }; }
    if (F.num_peaks_denoised < 5) return { ok: false, error: 'taps' };
    const sev = predict(model, F), m = model.medians;
    let eq;
    if (sev <= m[0]) eq = 0; else if (sev >= m[4]) eq = 4;
    else { let k = 0; while (sev > m[k + 1]) k++; eq = k + (sev - m[k]) / (m[k + 1] - m[k]); }
    const thr = m.slice(1).map((v, i) => Math.round(((m[i] + v) / 2) * 1000) / 1000);
    const zone = thr.filter(v => v <= sev).length;
    return { ok: true, severity: sev, score10: Math.round(10 * (1 - eq / 4) * 10) / 10, zone, label: ZONES[zone], features: F };
  }

  root.RainetML = { liveInput, features, predict, score, angleAndWrist };
  if (typeof module !== 'undefined') module.exports = root.RainetML;
})(typeof window !== 'undefined' ? window : globalThis);
