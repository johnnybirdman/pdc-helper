// PDC Probe: one copy set to Play before an effect, one set to Listen after it.
// outlets: 0 test-sound level, 1 normal audio level, 2 record~, 3 the panel, 4 Reference button, 5 Check button,
// 6 mute~ (1 = the measuring part sleeps), 7 the recording buffer
inlets = 1; outlets = 8;
const LOG = "";                        // test builds: write every result here
const SECONDS = 8, USE = 7.5, LEVEL = 0.12;
let ready = false, role = 0, busy = "", reference = null, noiseBuf = null, recBuf = null, timer = null, safety = null;
let lines = ["", "", ""], tint = 0;

function say(a, b, c, t) { lines = [a || "", b || "", c || ""]; tint = t || 0; draw(); }
function draw() { outlet(3, "model", encodeURIComponent(JSON.stringify({ role, lines, tint }))); }
function names(n, r) {
  noiseBuf = new Buffer(n); recBuf = new Buffer(r);
  const d = makeNoise(); for (let i = 0; i < d.length; i += 4096) noiseBuf.poke(1, i, Array.from(d.subarray(i, i + 4096)));
  ready = true; idle(); nap();
  me = me || new LiveAPI("this_device"); announce();
}
// ---- orders from PDC Helper: remote <what> <device id> [argument]. Only the probe with that id obeys,
// whatever its Role menu says, so a parked pair needs no setting up and stays silent otherwise.
let me = null, orders = null;
const myId = () => me ? String(me.id) : "0";
function announce() { if (ready && Number(myId())) messnamed("pdcprobe_res", "here", Number(myId())); }
function remote(what, id, arg) {
  if (what === "hello") { announce(); return; }
  if (!ready || String(id) !== myId()) return;
  if (what === "tone") sound(Number(arg));
  else if (what === "hush") hush();
  else if (what === "stop") { sound(0); stopMeasuring(); if (hushed) release(TAIL); }
  else if (what === "measure" && !busy) {
    let o; try { o = JSON.parse(decodeURIComponent(String(arg))); } catch (e) { return; }
    orders = o; start(o.lag ? "delay" : o.want ? "check" : "reference");
  }
}
function stopMeasuring() {
  if (!busy) return;
  if (timer) timer.cancel();
  outlet(2, 0); toneOut(0); release(TAIL); busy = ""; orders = null; reset(); idle(); napSoon();
}
// the track this probe is on, as one word: a Listen probe used by hand only wakes the Play probe on its own track
function trackKey() { me.path = "this_device"; const m = /live_set (?:tracks \d+|return_tracks \d+|master_track)/.exec(String(me.path).replace(/"/g, "")); return m ? m[0].replace(/ /g, "_") : ""; }
function toneOut(on) {
  if (orders) messnamed("pdcprobe_cmd", "tone", Number(orders.play), on);
  else messnamed("pdcprobe_tone", on, trackKey());
}
function idle() {
  if (role === 0) say("PLAY", "Sends the test sound when a Listen probe asks.", "Put this first on the track, before any plug-in with latency.");
  else say("LISTEN", reference ? "Reference saved. Turn the latency on, then press Check." : "Turn off plug-ins with latency, then press Reference.", "Put this right after the synced effect. Live must be playing.");
}
function setrole(v) { if (busy) return; role = Number(v) ? 1 : 0; if (ready) idle(); }
function doref(v) { if (Number(v)) measure("reference"); }
function check(v) { if (Number(v)) measure("check"); }
function tone(on, track) { if (role === 0 && ready && (!track || track === trackKey())) sound(on); }
// A probe that isn't measuring costs next to nothing: its noise, clock and recorder are switched
// off, and the 10 s recording is only given memory while a Listen probe is working.
let awake = false, sounding = false, napTask = null;
function wake() { if (napTask) napTask.cancel(); if (!awake) { awake = true; outlet(6, 0); } }
function nap() { if (busy || sounding) return; awake = false; outlet(6, 1); outlet(7, "size", 10); }
function napSoon() { if (napTask) napTask.cancel(); napTask = new Task(nap); napTask.schedule(300); }   // after the fades
// A probe passes the audio on, except while it plays the noise itself or while it is hushed: then nothing gets
// past it. The Listen probe is hushed before the noise starts and until the last of it has rung out, so the
// noise never leaves the track. If nobody ends the hush, it ends by itself.
const TAIL = 2500;
let hushed = false, hushTask = null;
function dry() { outlet(1, sounding || hushed ? 0 : 1); }
function hush() { hushed = true; dry(); release(70000); }
function release(ms) { if (hushTask) hushTask.cancel(); hushTask = new Task(() => { hushed = false; dry(); }); hushTask.schedule(ms); }
function sound(on) {
  sounding = !!Number(on); if (sounding) wake(); else napSoon();
  if (safety) safety.cancel();
  dry(); outlet(0, sounding ? LEVEL : 0);
  if (Number(on)) { safety = new Task(() => { sounding = false; outlet(0, 0); dry(); napSoon(); }); safety.schedule((SECONDS + 4) * 1000); }   // never get stuck on
}
function reset() { outlet(4, 0); outlet(5, 0); }
function measure(kind) {
  if (!ready || busy) return;
  if (role !== 1) { reset(); say("PLAY", "Press the buttons on the Listen probe instead."); return; }
  if (kind === "check" && !reference) { reset(); say("LISTEN", "Save a reference first.", "Turn off plug-ins with latency, then press Reference.", 1); return; }
  start(kind);
}
let secs = SECONDS;
function start(kind) {
  secs = kind === "delay" ? 4 : SECONDS;
  busy = kind; wake(); outlet(7, "size", 10000); say("LISTEN", "Measuring for " + secs + " seconds…");
  hush();                               // keep the test sound out of the speakers: silent first, then the noise
  const then = (ms, fn) => { timer = new Task(fn); timer.schedule(ms); };
  then(100, () => { toneOut(1); then(1100, () => { outlet(2, 1); then(secs * 1000, finish); }); });
}
function finish() {
  outlet(2, 0); toneOut(0);
  const kind = busy, job = orders, base = job ? job.want : reference; let r; orders = null;
  try { r = read(kind === "check" ? base : null); } catch (e) { r = { err: "Measuring failed: " + e }; }
  timer = new Task(() => { busy = ""; reset(); napSoon(); }); timer.schedule(700);   // let the last of it ring out
  if (job) hush(); else release(TAIL);      // PDC Helper says when its test is over
  if (LOG) { const f = new File(LOG, "write"); if (f.isopen) { f.position = f.eof; f.writeline(JSON.stringify({ t: Date.now(), kind, r, early: kind === "check" && !r.err ? compare(base, r) : null })); f.close(); } }
  if (job) {                             // PDC Helper asked: it shows the result
    if (!r.err && kind === "check") r.early = compare(base, r);
    messnamed("pdcprobe_res", "result", Number(myId()), encodeURIComponent(JSON.stringify(r)));
    idle(); return;
  }
  if (r.err) { say("LISTEN", r.err, r.delayMs !== undefined ? "Real delay here: " + r.delayMs.toFixed(2) + " ms" : "", 1); return; }
  const delay = "Real delay here: " + r.delayMs.toFixed(2) + " ms";
  if (kind === "reference") {
    reference = r;
    if (r.delayMs > 0.5) say("LISTEN", "Reference saved, but there is still some latency.", delay + ". Turn that plug-in off and press Reference again.", 1);
    else say("LISTEN", "Reference saved. Turn the latency on, then press Check.", delay + " · repeats every " + beats(r.period) + " at " + r.bpm.toFixed(1) + " BPM", 2);
    return;
  }
  const e = compare(reference, r), shaky = r.spreadMs === null || r.spreadMs > 1;
  const word = Math.abs(e) < 0.5 ? "In time" : Math.abs(e).toFixed(1) + " ms " + (e > 0 ? "early" : "late");
  say("LISTEN", word + (shaky ? " (rough reading)" : ""), delay + " · difference " + e.toFixed(2) + " ms", Math.abs(e) < 0.5 ? 2 : 1);
}
function beats(p) { const n = { 0.25: "1/16", 0.5: "1/8", 1: "1/4", 2: "1/2", 4: "bar", 8: "2 bars" }; return n[p] || p.toFixed(2) + " beats"; }
function read(want) {
  const sr = recBuf.framecount() / recBuf.length() * 1000, n = Math.floor(sr * (secs - SECONDS + USE));
  const chan = c => { const o = new Float32Array(n); for (let i = 0; i < n; i += 4096) { const k = Math.min(4096, n - i); o.set(recBuf.peek(c, i, k), i); } return o; };
  return analyze([chan(1), chan(2)], chan(3), chan(4), chan(5), sr, want, busy === "delay");
}
function notifydeleted() { [timer, safety, napTask, hushTask].forEach(t => t && t.cancel()); if (busy) toneOut(0); }
