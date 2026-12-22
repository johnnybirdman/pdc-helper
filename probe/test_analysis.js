const fs = require('fs'), path = require('path');
eval(fs.readFileSync(path.join(__dirname, 'analysis.js'), 'utf8') + ';Object.assign(globalThis,{makeNoise,analyze,compare,wrap})');
const N = makeNoise(), SR = 48000, LEN = SR * 7.5; let bad = 0;
const nz = b => { const x = (b - Math.floor(b)) * N.length, i = Math.floor(x), f = x - i; return N[i] * (1 - f) + N[(i + 1) % N.length] * f; };
const shapes = { sine: x => 0.5 + 0.5 * Math.sin(2 * Math.PI * x), square: x => (x - Math.floor(x)) < 0.5 ? 1 : 0.1, saw: x => 1 - 0.9 * (x - Math.floor(x)) };
// the effect sees Live's position; its audio left the Play probe `delay` samples ago; `fix` holds the LFO back
function run({ bpm = 120, delay = 0, fix = 0, period = 0.5, shape = 'sine', stereo = true, filter = false, start = 5.3, after = 0, sr = SR }) {
  const k = bpm / 60 / sr, L = new Float32Array(LEN), R = new Float32Array(LEN), ref = new Float32Array(LEN), ph = new Float32Array(LEN), ppq = new Float32Array(LEN); let y = 0;
  for (let i = 0; i < LEN; i++) {
    const b = start + i * k, src = 0.1 * nz(b - (delay + after) * k), m = shapes[shape]((b - (fix + after) * k) / period), m2 = shapes[shape]((b - (fix + after) * k) / period + 0.5);
    ref[i] = nz(b); ph[i] = b - Math.floor(b); ppq[i] = start + Math.floor(i / 512) * 512 * k;
    if (filter) { y += (0.05 + 0.6 * m) * (src - y); L[i] = R[i] = y; } else { L[i] = src * m; R[i] = src * (stereo ? m2 : m); }
  }
  return [[L, R], ref, ph, ppq, sr];
}
function check(name, o, wantDelay, wantEarly) {
  const base = analyze(...run({ ...o, delay: 0, fix: 0, after: 0 })), now = base.err ? base : analyze(...run(o), base);
  const e = now.err ? NaN : compare(base, now), ok = !now.err && base.period === (o.period || 0.5) && Math.abs(now.delayMs - wantDelay) < 0.05 && Math.abs(e - wantEarly) < 0.3;
  if (!ok) bad++;
  console.log((ok ? '  ok   ' : '  FAIL ') + name, now.err || `delay ${now.delayMs.toFixed(2)} ms (want ${wantDelay}), early ${e.toFixed(2)} ms (want ${wantEarly}), period ${base.period}, spread ${now.spreadMs.toFixed(2)}`);
}
check('no latency', {}, 0, 0);
check('10 ms latency, no fix', { delay: 480 }, 10, 10);
check('10 ms latency, fixed', { delay: 480, fix: 480 }, 10, 0);
check('half fixed', { delay: 480, fix: 240 }, 10, 5);
check('corrected twice', { delay: 480, fix: 960 }, 10, -10);
check('latency after the effect too', { delay: 480, after: 960 }, 30, 10);
check('square LFO at 150 BPM', { bpm: 150, delay: 960, shape: 'square', period: 1 }, 20, 20);
check('saw LFO, both channels together', { delay: 480, shape: 'saw', period: 1, stereo: false }, 10, 10);
check('moving filter', { delay: 480, filter: true, period: 1 }, 10, 10);
check('one-bar LFO starting mid-song', { delay: 2281, period: 4, start: 37.6 }, 2281 / 48, 2281 / 48);
check('dotted 1/8', { bpm: 97, delay: 480, period: 0.75 }, 10, 10);
// PDC Helper's delay reading: 3.5 s, with another synced effect pumping hard in between
for (const sr of [44100, 48000]) { const r = run({ delay: 480, period: 0.5 }), n = Math.floor(3.5 * sr), k = 2 / 48000;
  for (let i = 0; i < LEN; i++) { const g = Math.min(1, ((5.3 + i * k) % 1) * 1.6); r[0][0][i] *= g; r[0][1][i] *= g; }
  const d = analyze(r[0].map(x => x.slice(0, n)), r[1].slice(0, n), r[2].slice(0, n), r[3].slice(0, n), 48000, null, true), ok = Math.abs(d.delayMs - 10) < 0.05; if (!ok) bad++;
  console.log((ok ? '  ok   ' : '  FAIL ') + 'delay only, through a pumping effect, ' + n + ' samples: ' + (d.err || d.delayMs.toFixed(2))); }
const s = run({}); s[2].fill(0); const e1 = analyze(...s).err; if (!/play/.test(e1)) bad++; console.log('  stopped:', e1);
const q = run({}); q[0][0].fill(0); q[0][1].fill(0); const e2 = analyze(...q).err; if (!/No sound/.test(e2)) bad++; console.log('  silent:', e2);
const t0 = Date.now(); analyze(...run({})); console.log('  time', Date.now() - t0, 'ms');
console.log(bad ? bad + ' FAILED' : 'all passed'); process.exit(bad ? 1 : 0);
