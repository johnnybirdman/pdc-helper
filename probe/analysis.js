// PDC Probe maths. No Max objects in here, so node can test it.
// a[0], a[1]: the audio after the effect; ref: the noise as it plays here right now;
// ph: position in the beat (0..1); ppq: song position in beats (coarse, used for the whole beats only)
const PERIODS = [1/6, 1/4, 1/3, 1/2, 2/3, 3/4, 1, 4/3, 3/2, 2, 3, 4, 6, 8];   // in beats
const NOISE_N = 48000;
function makeNoise() {                      // the same noise in every probe; ends at 0, so a stopped transport is silent
  let s = 12345, y = 0; const d = new Float32Array(NOISE_N);
  const r = () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2147483648 - 1;
  for (let i = 0; i < NOISE_N; i++) { y += 0.45 * (r() - y); d[i] = y * Math.min(1, i / 64, (NOISE_N - 1 - i) / 64); }
  return d;
}
function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) { let b = n >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b;
    if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
  for (let len = 2; len <= n; len <<= 1) {
    const h = len >> 1, c = new Float64Array(h), s = new Float64Array(h);
    for (let k = 0; k < h; k++) { c[k] = Math.cos(2 * Math.PI * k / len); s[k] = -Math.sin(2 * Math.PI * k / len); }
    for (let i = 0; i < n; i += len) for (let k = 0; k < h; k++) {
      const p = i + k, q = p + h, x = re[q] * c[k] - im[q] * s[k], y = re[q] * s[k] + im[q] * c[k];
      re[q] = re[p] - x; im[q] = im[p] - y; re[p] += x; im[p] += y; }
  }
}
const wrap = (x, p) => x - p * Math.round(x / p);      // to -p/2..p/2
function beatsOf(ph, ppq) {
  const n = ph.length, b = new Float64Array(n); let w = 0;
  for (let i = 0; i < n; i++) { if (i && ph[i] < ph[i - 1] - 0.5) w++; b[i] = w + ph[i]; }
  const slope = (b[n - 1] - b[0]) / (n - 1);
  if (!(slope > 0)) return { err: "Press play in Live first." };
  for (let i = 0; i < n; i += 64) if (Math.abs(b[i] - b[0] - slope * i) > 0.01) return { err: "Playback jumped or the tempo changed. Try again." };
  const m = n >> 1, whole = ppq ? Math.round(ppq[m] - b[m]) : 0;
  return { b0: b[0] + whole, slope };
}
function delayOf(a, ref, beat) {
  const N = 131072, W = 65536, n = ref.length, max = Math.min(W - 1, Math.floor(beat) - 32), sum = new Float64Array(max);
  let ea = 0, er = 0;
  for (let k = 0; k < 4; k++) {
    const s = Math.floor(k * (n - N) / 3), ar = new Float64Array(N), ai = new Float64Array(N), rr = new Float64Array(N), ri = new Float64Array(N);
    for (let i = 0; i < W; i++) { rr[i] = ref[s + i]; er += rr[i] * rr[i]; }
    for (let i = 0; i < N; i++) { ar[i] = a[s + i]; if (i < W) ea += ar[i] * ar[i]; }
    fft(ar, ai); fft(rr, ri);
    // conj(ref) * audio, then an inverse FFT through a swap
    const xr = new Float64Array(N), xi = new Float64Array(N);
    for (let i = 0; i < N; i++) { xr[i] = ar[i] * rr[i] + ai[i] * ri[i]; xi[i] = ai[i] * rr[i] - ar[i] * ri[i]; }
    fft(xi, xr);
    for (let i = 0; i < max; i++) sum[i] += xr[i] / N;
  }
  let at = 0; for (let i = 1; i < max; i++) if (Math.abs(sum[i]) > Math.abs(sum[at])) at = i;
  return { lag: at, corr: ea * er > 0 ? Math.abs(sum[at]) / Math.sqrt(ea * er) : 0 };
}
function fit(env, t, p, from, to) {          // how strongly, and how late, env repeats every p beats
  const k = Math.floor((t[to - 1] - t[from]) / p); if (k < 1) return null;
  const end = t[from] + k * p; let c = 0, s = 0, m = 0, n = 0;
  for (let i = from; i < to && t[i] < end; i++) { m += env[i]; n++; }
  m /= n;
  for (let i = from; i < to && t[i] < end; i++) { const w = 2 * Math.PI * t[i] / p; c += (env[i] - m) * Math.cos(w); s += (env[i] - m) * Math.sin(w); }
  return { amp: 2 * Math.hypot(c, s) / n / (m || 1), late: Math.atan2(s, c) / (2 * Math.PI) * p };
}
// delayOnly: just the delay from the Play probe, whatever other effects do to the level in between
function analyze(a, ref, ph, ppq, sr, want, delayOnly) {
  const g = beatsOf(ph, ppq); if (g.err) return g;
  const beat = 1 / g.slope, n = ref.length, mono = new Float64Array(n);
  let la = 0, lb = 0; for (let i = 0; i < n; i++) { la += a[0][i] ** 2; lb += a[1][i] ** 2; mono[i] = a[0][i] + a[1][i]; }
  if (la + lb < 1e-7 * n) return { err: "No sound arrived. Put a Play probe earlier on this track." };
  let d = delayOf(mono, ref, beat);
  if (d.corr < 0.15) d = delayOf(a[la > lb ? 0 : 1], ref, beat);
  if (d.corr < 0.05) return { err: "The test sound isn't recognisable here. Pitch and frequency effects can't be measured." };
  if (delayOnly) return { delayMs: d.lag / sr * 1000, corr: d.corr, bpm: 60 * sr / beat };
  const H = Math.round(sr * 0.002), cnt = Math.floor((n - d.lag) / H), t = new Float64Array(cnt), env = [new Float64Array(cnt), new Float64Array(cnt)];
  for (let j = 0; j < cnt; j++) {
    let r = 1e-9, x = 0, y = 0;
    for (let i = j * H; i < (j + 1) * H; i++) { r += ref[i] ** 2; x += a[0][i + d.lag] ** 2; y += a[1][i + d.lag] ** 2; }
    env[0][j] = Math.sqrt(x / r); env[1][j] = Math.sqrt(y / r); t[j] = g.b0 + (j * H + H / 2 + d.lag) * g.slope;
  }
  // the noise is quiet around each beat's seam: drop outliers there by holding the last good value
  for (const e of env) { const q = Array.from(e).sort((u, v) => u - v)[Math.floor(cnt * 0.98)] * 1.5; for (let j = 1; j < cnt; j++) if (e[j] > q) e[j] = e[j - 1]; }
  let best = null;
  for (const ch of want ? [want.ch] : [0, 1]) for (const p of want ? [want.period] : PERIODS) {
    const f = fit(env[ch], t, p, 0, cnt); if (f && (!best || f.amp > best.amp * 1.02)) best = Object.assign(f, { ch, period: p });
  }
  const ms = 1000 * beat / sr, delayMs = d.lag / sr * 1000;
  if (!best || best.amp < 0.03) return { err: "No synced movement found here.", delayMs, corr: d.corr };
  const h = cnt >> 1, f1 = fit(env[best.ch], t, best.period, 0, h), f2 = fit(env[best.ch], t, best.period, h, cnt);
  return { delayMs, corr: d.corr, bpm: 60000 / ms, beatMs: ms, period: best.period, ch: best.ch, depth: best.amp,
           at: wrap(best.late - d.lag * g.slope, best.period),            // where the movement sits in the audio, in beats
           spreadMs: f1 && f2 ? Math.abs(wrap(f1.late - f2.late, best.period)) * ms : null };
}
// earlyMs > 0: the movement comes earlier in the audio than it did in the reference
function compare(refRes, now) { return wrap(refRes.at - now.at, now.period) * now.beatMs; }
