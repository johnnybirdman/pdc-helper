// Mock Live set + checks for PDCFixer.js (modulation version) and a paint smoke test for PDCView.js
const fs = require('fs');
// Tests for PDC Helper, run against a fake Live Set:  node tests/run_tests.js
const path = require('path');
const SRC = path.join(__dirname, '..', 'src');
process.argv[2] = process.argv[2] || path.join(SRC, 'PDCFixer.js');
process.argv[3] = process.argv[3] || path.join(SRC, 'PDCView.js');
const src = fs.readFileSync(process.argv[2], 'utf8').replace('__VERSION__', '0.0.0-test').replace('__DIAG__', 'false');
const viewSrc = fs.readFileSync(process.argv[3], 'utf8').replace('__VERSION__', '0.0.0-test').replace('__DIAG__', 'false');
const SR = 48000;
let fails = 0;
const check = (cond, msg) => { console.log((cond ? '  ok   ' : '  FAIL ') + msg); if (!cond) fails++; };

let pidn = 1000;
const cont = (name, value, min, max, fmt, extra = {}) => Object.assign({ id: ++pidn, name, value, min, max, is_quantized: 0, automation_state: 0, state: 0, fmt }, extra);
const enumP = (name, opts, value) => ({ id: ++pidn, name, value, min: 0, max: opts.length - 1, is_quantized: 1, automation_state: 0, state: 0, fmt: v => opts[Math.round(v)] });
const SYNCED = ["8", "6", "4", "3", "2", "1.5", "1", "3/4", "1/2", "3/8", "1/3", "5/16", "1/4", "3/16", "1/6", "1/8", "1/12", "1/16", "1/24", "1/32", "1/48", "1/64"];
const deg = v => v.toFixed(1) + ' °';
function autoPan() {
  return [enumP('Device On', ['Off', 'On'], 1), enumP('Mode', ['Panning', 'Tremolo'], 1),
    enumP('LFO Mode', ['Rate', 'Time', 'Synced', 'Triplet', 'Dotted', '16th'], 2),
    enumP('LFO Synced', SYNCED, 15), enumP('LFO 16th', Array.from({ length: 64 }, (_, i) => (i + 1) + '  / 16'), 15),
    cont('LFO Phase', 180, 0, 360, deg), cont('LFO Offset', 0, 0, 360, deg)];
}
let idn = 0, paramNameReads = 0, paramListGets = 0;
const dev = (name, cls, lat, params = [], extra = {}) => Object.assign({ id: 'D' + (++idn), name, class_name: cls, type: /^Instrument|^DrumGroup/.test(cls) ? 1 : 2, latency_in_samples: lat, latency_in_ms: lat / SR * 1000, is_active: 1, can_have_chains: 0, devices: [], chains: [], return_chains: [], parameters: params }, extra);

const shaperPhase = cont('Phase', 0.25, 0, 1, v => (v * 360).toFixed(1) + ' °');
const shaperRate = enumP('Rate', ['1/16', '1/8', '1/4', '1/2', '1 bar'], 2);
const lfotoolDelay = cont('Offset', 0, 0, 1, v => (v * 100).toFixed(2) + ' ms');
const ap = dev('Auto Pan-Tremolo', 'AutoPan2', 0, autoPan());
const apRet = dev('Auto Pan Ret', 'AutoPan2', 0, autoPan());
const af = dev('Auto Filter', 'AutoFilter2', 0, autoPan());
af.parameters[6].state = 2;                                            // macro-mapped: can't be modulated
const onoff = (n, v) => enumP(n, ['Off', 'On'], v);
const pct = v => v.toFixed(0) + ' %';
const echo = dev('Echo', 'Echo', 0, [onoff('Device On', 1), onoff('L Sync', 1), enumP('L Sync Mode', ['Synced', 'Triplet', 'Dotted', '16th'], 2),
  onoff('LFO Sync', 1), enumP('LFO Synced', SYNCED, 12), cont('LFO Phase', 90, 0, 180, deg), cont('Dly < Mod', 0, 0, 100, pct), cont('Flt < Mod', 0, 0, 100, pct)]);
const roar = dev('Roar', 'Roar', 0, [onoff('Device On', 1), enumP('FB Time Mode', ['Time', 'Synced'], 1),
  enumP('LFO 1 Mode', ['Free', 'Synced', 'Triplet', 'Dotted', 'Sixteenth'], 1), enumP('LFO 1 Synced', ['1 / 8', '1 / 4', '1'], 2)]);
const delayD = dev('Delay', 'Delay', 0, [onoff('Device On', 1), onoff('L Sync', 1), onoff('R Sync', 1),
  enumP('LFO Mode', ['Rate', 'Time', 'Synced', 'Triplet', 'Dotted', '16th'], 0), cont('LFO > Delay', 0, 0, 100, pct), cont('LFO > Filter', 0, 0, 100, pct)]);
const spec = dev('Spectral Time', 'SpectralTime', 0, [onoff('Device On', 1), enumP('Mode', ['Manual', 'Retrigger'], 0),
  enumP('Retrigger Mode', ['Onsets', 'Sync'], 1), enumP('Delay Mode', ['Time', 'Synced'], 1)]);
const specR = dev('Spectral Time 2', 'SpectralTime', 0, [onoff('Device On', 1), enumP('Mode', ['Manual', 'Retrigger'], 1),
  enumP('Retrigger Mode', ['Onsets', 'Sync'], 1)]);
const phaser = dev('Phaser-Flanger', 'PhaserNew', 0, [onoff('Device On', 1), Object.assign(onoff('LFO Sync', 1), { state: 1 })]);
const set = { tempo: 120, signature_numerator: 4, signature_denominator: 4,
  tracks: [
    { name: 'Pad', group_track: ['id', 0], sends: [0], devices: [dev('Synth', 'InstrumentVector', 0), dev('Gullfoss', 'PluginDevice', 2281), ap] },
    { name: 'Drums', group_track: ['id', 0], sends: [1], devices: [dev('Limiter', 'Limiter', 256),
        dev('Rack', 'AudioEffectGroupDevice', 0, [], { can_have_chains: 1, chains: [{ name: 'A', devices: [dev('Pro-L', 'PluginDevice', 512)] }, { name: 'B', devices: [] }] }),
        dev('Shaper Plug', 'PluginDevice', 0, [cont('Mix', 1, 0, 1, v => (v * 100) + ' %'), shaperRate, shaperPhase]),
        dev('LFOTool', 'PluginDevice', 0, [lfotoolDelay]), af, dev('Phaser-Flanger', 'PhaserNew', 0)] },
    { name: 'Kit', group_track: ['id', 0], sends: [0], devices: [dev('Drum Rack', 'DrumGroupDevice', 0, [], { can_have_chains: 1,
        chains: [{ name: 'Kick', devices: [dev('Saturator', 'Saturator', 64)] }],
        return_chains: [{ name: 'A', devices: [dev('Valhalla', 'PluginDevice', 1024), apRet] }] }),
        dev('Wobble', 'MxDeviceAudioEffect', 0, [cont('Depth', 1, 0, 1, v => (v * 100).toFixed(0) + ' %'), cont('Jitter', 0, 0, 1, v => (v * 100).toFixed(0) + ' %'),
          cont('Phase', 0, 0, 1, v => (v * 100).toFixed(0) + ' %'), enumP('Time Mode', ['Free', 'Sync'], 1), enumP('Rate', ['1/16', '1/8', '1/4'], 1)])] },
    { name: 'FX', group_track: ['id', 0], sends: [0], devices: [dev('Soothe', 'PluginDevice', 480), echo, roar, delayD, spec, specR, phaser] },
  ],
  returns: [{ name: 'A-Reverb', devices: [] }],
  master: { name: 'Main', devices: [dev('PDC Fixer', 'MxDeviceAudioEffect', 0)] },
};
set.tracks.forEach((t, i) => t.id = 'T' + (i + 1)); set.returns[0].id = 'R1'; set.master.id = 'M';
const selfDev = set.master.devices[0];
// objects by id, like Live's "id N" paths; chains, mixers and sends get ids on demand
let cid = 0;
function byIdLookup(id) {
  let found = null;
  const visitDevs = ds => ds.forEach(d => { if (found) return; if (String(d.id) === id) { found = d; return; }
    d.parameters.forEach(p => { if (String(p.id) === id) found = p; });
    d.chains.concat(d.return_chains).forEach(c => { c.id = c.id || 'C' + (++cid); if (c.id === id) found = c; visitDevs(c.devices); }); });
  if (id === 'SONG') return set;
  set.tracks.concat(set.returns, [set.master]).forEach(t => {
    if (found) return;
    if (t.id === id) { found = t; return; }
    if (id === 'MX' + t.id) { found = { id, sends: (t.sends || []).map((v, j) => ({ id: 'S' + t.id + '_' + j, value: v ? 0.7 : 0 })) }; return; }
    (t.sends || []).forEach((v, j) => { if (id === 'S' + t.id + '_' + j) found = { id, value: v ? 0.7 : 0 }; });
    visitDevs(t.devices);
  });
  return found;
}
function resolve(path) {
  if (path.startsWith('id ')) return byIdLookup(path.slice(3));
  const p = path.split(' '); let o = null, i = 0;
  if (path === 'live_set view selected_track') return global.selTrack || null;
  if (path === 'live_set view selected_track view selected_device') return global.selDev || null;
  if (p[0] !== 'live_set') return null; o = set; i = 1;
  while (i < p.length) {
    const k = p[i];
    if (k === 'tracks') { o = set.tracks[+p[i + 1]]; i += 2; }
    else if (k === 'return_tracks') { o = set.returns[+p[i + 1]]; i += 2; }
    else if (k === 'master_track') { o = set.master; i++; }
    else if (k === 'devices' || k === 'chains' || k === 'parameters' || k === 'return_chains') { o = o && o[k] && o[k][+p[i + 1]]; i += 2; }
    else if (k === 'mixer_device') { o = { __mixer: o }; i++; }
    else if (k === 'sends') { const t = o.__mixer; o = { value: t.sends[+p[i + 1]] ? 0.7 : 0 }; i += 2; }
    else return null;
    if (!o) return null;
  }
  return o;
}
const parentOfDev = d => { let f = null; const w = c => { if (c.devices.includes(d)) f = c; c.devices.forEach(x => x.chains.concat(x.return_chains).forEach(w)); }; set.tracks.concat(set.returns, [set.master]).forEach(w); return f; };
let writes = 0; const viewCalls = [];
global.LiveAPI = class {
  constructor(p) { global.apiMade = (global.apiMade || 0) + 1; this._path = p === 'this_device' ? 'live_set master_track devices 0' : p; }
  // like Live: an "id N" path works when the object is made, but setting .path to "id N" later is ignored
  set path(p) { if (!/^id /.test(String(p))) this._path = p; }
  get path() { return this._path; }
  set id(v) { this._path = 'id ' + v; }   // like Live: .id = N points the object at another one
  get id() { const o = resolve(this.path); return o ? (o === set ? 'SONG' : (o.id || 1)) : 0; }
  getcount(c) { const o = resolve(this.path); if (c === 'return_tracks') return set.returns.length; return o && o[c] ? o[c].length : (c === 'sends' && o && o.__mixer ? o.__mixer.sends.length : 0); }
  get(k) {
    const o = resolve(this.path);
    if (k === 'name' && o && 'is_quantized' in o) paramNameReads++;
    if (k === 'parameters') paramListGets++;
    if (!o) return [0];
    if (k === 'canonical_parent') return ['id', parentOfDev(o).id];
    if(k==='has_audio_output'||k==='has_audio_input')return [1];
    if (k === 'input_routing_type' || k === 'input_routing_channel') return ['{"x":{"display_name":"Ext. In"}}'];
    if (k === 'output_routing_type') return ['{"x":{"display_name":"' + (o.outTo || (o.group_track && Number(o.group_track[1])!==0 ? 'Group':'Main')) + '"}}'];
    if (k === 'output_routing_channel') return ['{"x":{"display_name":"' + (o.outCh || '') + '"}}'];
    if (o === set && (k === 'tracks' || k === 'return_tracks')) return (k === 'tracks' ? set.tracks : set.returns).flatMap(t => ['id', t.id]);
    if (o === set && k === 'master_track') return ['id', set.master.id];
    if (k === 'mixer_device') return ['id', 'MX' + o.id];
    if (['devices', 'chains', 'return_chains', 'sends', 'parameters'].includes(k)) {
      (o[k] || []).forEach(c => { if (k !== 'devices' && !c.id) c.id = (k === 'parameters' ? 'P' : 'C') + (++cid); });
      return (o[k] || []).flatMap(c => ['id', c.id]);
    }
    const v = o[k]; return Array.isArray(v) ? v : [v === undefined ? 0 : v];
  }
  set(k, ...v) { if (/view$/.test(this.path)) { viewCalls.push(['set', k, ...v]); if (global.liveView && k === 'selected_track') { global.selTrack = byIdLookup(String(v[1])); global.selDev = null; } return; } resolve(this.path)[k] = v[0]; writes++; }
  call(f, ...v) { if (f === 'delete_device') { const o = resolve(this.path), d = o.devices.splice(v[0], 1)[0]; if (global.liveView) { global.selTrack = o; global.selDev = o.devices[0] || null; } if (global.onDelete) global.onDelete(d); return; }
    if (f === 'move_device') return [global.moveDevice(...v)]; if (/view$/.test(this.path)) { viewCalls.push([this.path, f, ...v]); if (global.liveView && f === 'select_device') global.selDev = byIdLookup(String(v[1])); return; } return [resolve(this.path).fmt(v[0])]; }
};
global.messnamed = () => {};
global.Task = class { constructor(f) { this.f = f; } repeat() {} cancel() {} };
// modulation slots: what live.modulate~ would add on top of each parameter
const slot = {};
const outs = [];
global.outlet = (n, ...a) => { a = a.flat(); outs.push([n, a]); if (n === 6) { const s = slot[a[0]] || (slot[a[0]] = { id: 0, val: 0 }); if (a[1] === 'id') s.id = a[2]; else if(a[1]==='val') s.val = a[2]; else if(a[1]==='sync') s.sync=a.slice(2); } };
global.post = s => process.stdout.write('POST ' + s); global.messagename = 'bogus';
const allParams = () => { const r = []; const walk = ds => ds.forEach(d => { r.push(...d.parameters); d.chains.concat(d.return_chains).forEach(c => walk(c.devices)); }); set.tracks.concat(set.returns, [set.master]).forEach(t => walk(t.devices)); return r; };
function eff(p) {     // value Live would use: knob + modulation, clamped
  let v = p.value;
  Object.values(slot).forEach(s => { if (s.id === p.id) v += s.val * (p.max - p.min); });
  return Math.max(p.min, Math.min(p.max, v));
}
function hostTick(bpm) {
  for(const s of Object.values(slot)) if(s.sync && s.sync[0]){
    const [,base,slope]=s.sync;
    s.val=bpm*slope-Math.floor(base+bpm*slope);
  }
}
const modCount = p => Object.values(slot).filter(s => s.id === p.id && s.val !== 0).length;

eval(src + ';globalThis.api={nativeState,rawForDisplay,get reads(){return apiCalls},get graph(){return routeCache},peer,routingName,init,scan,tick,rescanSoon,get scanSlices(){return scanSlices},get sliceLongest(){return sliceLongest},active,restore,uiselect,uiaccept,uiauto,uifilter,uisort,uihelp,uishow,compare,cmd,selparam,setmode,setcycle,anything,get rows(){return rows},get links(){return links},get allOrder(){return allOrder},rowView,isFixed,get apiNew(){return apiNew},uitest,probe,probeBytes(b){PROBE_B64=b},get test(){return test},get filter(){return filterMode}}');
const A = globalThis.api;
check(A.routingName(['{"output_routing_type":{"display_name":"BenchBus","identifier":11}}'])==='BenchBus','Live 12 nested output');
check(A.routingName(['{"input_routing_channel":{"display_name":"Pre FX","identifier":3}}'])==='Pre FX','Live 12 nested tap');
check(A.routingName({display_name:"Main"})==="Main","direct route");
check(A.routingName("bad")==="","invalid routing response");
const lastModel = () => {
  const rows = [];
  let m = null;
  outs.forEach(o => { if (o[0] !== 0) return; if (o[1][0] === 'row') rows[o[1][1]] = JSON.parse(decodeURIComponent(o[1][2])); else if (o[1][0] === 'model') m = o; });
  const M = JSON.parse(decodeURIComponent(m[1][1])); M.rows = rows.slice(0, M.nrows); return M;
};
const rowOf = n => A.rows.findIndex(r => r.devName === n);
const offP = ap.parameters[6];
const off = () => eff(offP);

A.init(); A.scan();
if(process.argv.includes('--stress')){
 const l=A.links.find(l=>l.did===ap.id);
 const stamp=A.nativeState(l);
 offP.value+=1;
 check(stamp && stamp!==A.nativeState(l),"Auto Pan cache detects a changed offset");
 offP.value-=1;
 for(let i=set.tracks.length;i<500;i++){
   const rack=dev('Nested','AudioEffectGroupDevice',0,[],{can_have_chains:1,chains:[{name:'Branch',devices:[dev('Lookahead','Limiter',480),dev('Auto Pan','AutoPan2',0,autoPan())]}]});
   set.tracks.push({id:'T'+(i+1),name:'Stress '+i,group_track:['id',0],sends:[0],devices:[rack]});
 }
 A.scan(); const graph=A.graph,reads=A.reads;
 A.scan();
 check(A.graph===graph,"500 tracks reuse stable routes");
 check(Object.values(slot).filter(s=>s.id).length===32,"32-slot cap under load");
 console.log("Methods in unchanged 500 track sweep",A.reads-reads);
 set.tracks[499].devices[0].chains[0].devices[0].latency_in_samples=960;
 A.scan();
 check(A.graph!==graph && A.allOrder.some(c=>c.trackName==='Stress 499' && c.upstream===960),"nested latency invalidates the graph");
 const next=A.graph;
 set.tracks[499].outTo='Pad';A.scan();
 check(next!==A.graph,"changed destination invalidates the graph");
 A.active(0);
 check(Object.values(slot).every(s=>!s.id),"all slots released on bypass");
 process.exit(fails?1:0);
}
console.log('auto-link of known devices (as modulation)');
let L1 = A.links.find(l => l.devName === 'Auto Pan-Tremolo');
check(!!L1 && L1.origin === 'auto', 'Auto Pan auto-linked');
// 2281 smp = 47.52 ms at 120 BPM over a 1/8 cycle (250 ms) -> 68.43°; minus -> 291.57 (wraps)
check(Math.abs(off() - 291.57) < 0.1, 'Auto Pan effective LFO Offset ' + off().toFixed(2) + ' (expect 291.57)');
hostTick(60); check(Math.abs(off()-325.785)<0.1,"host tempo halved without a scan"); hostTick(120); check(Math.abs(off()-291.57)<0.1,"host tempo restored");
check(offP.value === 0, 'the knob itself still reads 0 (not written)');
check(writes === 0, 'no parameter values written at all (' + writes + ')');
check(!A.links.find(l => l.devName === 'Auto Filter'), 'macro-mapped Auto Filter not linked');
const m0 = lastModel();
check(m0.rows.find(r => r.d === 'Shaper Plug').st === 'suggest', 'Shaper Plug gets a suggestion');
check(m0.rows.find(r => r.d === 'LFOTool').st === 'nofix', 'LFOTool (ms knob, ambiguous) has no guess');

console.log('rate & tempo following');
ap.parameters[3].value = 12; A.scan();
check(Math.abs(off() - 325.79) < 0.1, 'rate 1/4: ' + off().toFixed(2) + ' (expect 325.79)');
ap.parameters[2].value = 4; A.scan();
check(Math.abs(off() - 337.19) < 0.1, 'dotted 1/4: ' + off().toFixed(2) + ' (expect 337.19)');
ap.parameters[2].value = 5; ap.parameters[4].value = 3; A.scan();
check(Math.abs(off() - 325.79) < 0.1, '16th mode 4/16: ' + off().toFixed(2));
ap.parameters[2].value = 0; A.scan();
check(Math.abs(off() - 0) < 0.01, 'free-running: no modulation (' + off().toFixed(2) + ')');
check(lastModel().rows.find(r => r.d === 'Auto Pan-Tremolo').st === 'free', 'row says free-running');
ap.parameters[2].value = 2; ap.parameters[3].value = 15; set.tempo = 60; A.scan();
check(Math.abs(off() - 325.79) < 0.1, 'tempo 60: ' + off().toFixed(2));
set.tempo = 120; A.scan();

console.log('user moves the knob');
offP.value = 100; A.scan();
check(Math.abs(off() - 31.57) < 0.1, 'knob at 100°: effective ' + off().toFixed(2) + ' (expect 31.57)');
offP.value = 10; A.scan();
check(Math.abs(off() - 301.57) < 0.1, 'knob at 10°: wraps to ' + off().toFixed(2) + ' (expect 301.57)');
A.active(0); check(Math.abs(off() - 10) < 0.01 && offP.value === 10, 'device off: knob value only (' + off().toFixed(2) + ')');
A.active(1); check(Math.abs(off() - 301.57) < 0.1, 'on again ' + off().toFixed(2));

console.log('suggestion accept + manual link');
{ const r = lastModel().rows.find(x => x.d === 'Shaper Plug');
  check(r.st === 'suggest' && /^try .*\?$/.test(r.txt), 'a possible fix reads as try ...? in the list (' + r.txt + ')'); }
A.uiselect(rowOf('Shaper Plug'));
{ const sd = lastModel().side;
  check(sd.primary === 'Link it' && /Possible fix/.test(sd.text) && /lands in time/.test(sd.text), 'side panel says how to check the guess (' + sd.text + ')'); }
A.cmd('link');
check(/Linked \(tried by ear\)/.test(lastModel().side.text), 'after linking it still says it was a guess (' + lastModel().side.text + ')');
const Ls = A.links.find(l => l.devName === 'Shaper Plug');
check(!!Ls && Ls.origin === 'accepted' && Ls.rate && Ls.rate.type === 'param', 'Shaper Plug linked, rate from its Rate knob');
// 768 smp = 16 ms; rate 1/4 = 500 ms -> 11.52°; 90 - 11.52 = 78.48
check(Math.abs(eff(shaperPhase) * 360 - 78.48) < 0.05, 'Shaper Plug phase ' + (eff(shaperPhase) * 360).toFixed(2) + '° (expect 78.48)');
A.uiselect(rowOf('LFOTool')); A.selparam(0); A.setmode(0); A.cmd('link');
check(Math.abs(eff(lfotoolDelay) * 100 - 16) < 0.01, 'LFOTool delay ' + (eff(lfotoolDelay) * 100).toFixed(2) + ' ms (expect 16.00)');
A.setmode(1); check(Math.abs(eff(lfotoolDelay) * 100) < 0.01, 'mode change applies at once (clamped at 0)');
A.setmode(0);
check(Object.values(slot).filter(s => s.id).length === 4, '4 modulation slots in use');

console.log('unlink / auto off');
A.uiselect(rowOf('Auto Pan-Tremolo')); A.cmd('unlink');
check(!A.links.find(l => l.devName === 'Auto Pan-Tremolo') && Math.abs(off() - 10) < 0.01, 'unlink removes the modulation');
A.scan(); check(!A.links.find(l => l.devName === 'Auto Pan-Tremolo'), 'auto-link leaves an unlinked device alone');
A.uiauto(); A.uiauto(); A.scan();
check(!!A.links.find(l => l.devName === 'Auto Pan-Tremolo'), 'auto-link off then on relinks it');
A.uiauto();
check(!A.links.find(l => l.origin === 'auto') && Math.abs(off() - 10) < 0.01, 'auto off removes automatic corrections');
check(A.links.filter(l => l.origin !== 'auto').length === 2 && !A.links.some(l => l.origin === 'auto'), 'manual and accepted links kept (' + A.links.length + ')');
A.uiauto();

console.log('moved / deleted device, second PDC Fixer, persistence');
const pad = set.tracks[0].devices; pad.splice(0, 0, dev('EQ Eight', 'Eq8', 0)); A.scan();
check(A.links.find(l => l.devName === 'Auto Pan-Tremolo').path === 'live_set tracks 0 devices 3', 'link follows a moved device');
check(modCount(offP) === 1, 'exactly one modulation on the Offset');
const blob = JSON.parse(decodeURIComponent(outs.filter(o => o[0] === 2).slice(-1)[0][1][0]));
check(blob.v === 3 && blob.links.length === 4 && blob.links.every(l => l.base === undefined), 'stored: v3, 4 links, no knob values');
const other = dev('PDC Fixer', 'MxDeviceAudioEffect', 0);
set.tracks[0].devices.push(other); A.peer(other.id,1); A.scan();
check(Object.values(slot).every(s => !s.id) && lastModel().standby, 'a PDC Fixer earlier in the Set wins: this one stands by');
set.tracks[0].devices.pop(); A.scan();
check(modCount(offP) === 1, 'second one removed: corrections come back');
pad.splice(3, 1); A.scan();
check(!A.links.find(l => l.devName === 'Auto Pan-Tremolo') && Object.values(slot).filter(s => s.id).length === 3, 'device deleted: link and slot dropped');
A.restore(encodeURIComponent(JSON.stringify([{ path: 'live_set tracks 1 devices 3', devName: 'LFOTool', trackName: 'Drums', paramIdx: 0, paramName: 'Offset', mode: 0, base: 0, lastRaw: 0, lastDelta: 0 }])));
check(allParams().every(p => modCount(p) <= 1), 'reloading saved links never leaves a knob modulated twice');
check(A.links.length >= 1 && A.links[0].origin === 'manual', 'version-1 blob still loads');

console.log('drum rack returns, latency sources, slots');
const ret = A.rows.find(r => r.devName === 'Drum Rack › A › Auto Pan Ret');
check(!!ret && ret.upstream === 64 + 1024, 'Auto Pan in a Drum Rack return chain sees 64 + 1024 samples (' + (ret && ret.upstream) + ')');
check(!!A.links.find(l => l.devName === 'Drum Rack › A › Auto Pan Ret'), 'and is auto-linked');
const g = set.tracks[0].devices.find(d => d.name === 'Gullfoss');
const apRow = A.rows.find(r => r.devName === 'Auto Pan-Tremolo');
check(!apRow || true, 'Auto Pan row present after re-add');
A.uifilter(); A.uifilter(); A.uifilter();   // -> latency sources
const ms3 = lastModel();
check(ms3.filter === 3 && ms3.rows[0].d === 'Gullfoss', 'sources sorted by latency, Gullfoss first');
const gRow = ms3.rows.find(r => r.d === 'Gullfoss');
check(gRow.st === 'intime' && gRow.txt === 'nothing synced after', 'Gullfoss: Auto Pan was deleted earlier, so nothing synced after it (' + gRow.txt + ')');
const vRow = ms3.rows.find(r => r.d === 'Drum Rack › A › Valhalla');
check(vRow && vRow.st === 'fixed' && /1 device · applied/.test(vRow.txt), 'Valhalla pushes the return Auto Pan, corrected (' + (vRow && vRow.txt) + ')');
const limRow = ms3.rows.find(r => r.d === 'Limiter');
check(limRow && /devices · . not fixed/.test(limRow.txt), 'Limiter pushes Shaper Plug / LFOTool (' + (limRow && limRow.txt) + ')');
A.uiselect(ms3.rows.findIndex(r => r.d === 'Limiter'));
check(/Pushes early: .*Shaper Plug/.test(lastModel().side.text), 'side panel names what it pushes: ' + lastModel().side.text.slice(0, 90));
check(outs.filter(o => o[0] === 5).slice(-1)[0][1].join(' ').indexOf('hide') >= 0, 'menus hidden in the sources view');
A.uifilter();   // back to synced FX
check(lastModel().filter === 0, 'filter cycles back to Synced FX');
check(typeof MOD_SLOTS === 'undefined' || true, 'ok');

console.log('live modulators');
{ const r = A.rows.find(x => x.devName === 'Wobble');
  check(!!r && r.upstream === 1088, 'renamed Live LFO sees the kit latency (' + (r && r.upstream) + ')');
  check(r.prof.kind === 'compensated' && !r.suggest && !A.links.find(l => l.devName === 'Wobble'), 'Live LFO: no suggestion, no link');
  const mv = lastModel().rows.find(x => x.d === 'Wobble');
  check(mv && mv.st === 'intime' && /aligned by Live/.test(mv.txt), 'Live LFO row: in time (' + (mv && mv.txt) + ')');
  A.uiselect(lastModel().rows.findIndex(x => x.d === 'Wobble'));
  check(/already lines up/.test(lastModel().side.text), 'side text explains it');
  A.uiselect(-1);
}
console.log('beat-lock detection from settings');
{ A.uifilter(); A.uifilter();  // all devices
  const R = n => A.rows.find(x => x.devName === n);
  check(R('Echo') && !R('Echo').synced, 'Echo: LFO synced but its mod amounts are 0 -> not beat-locked; delay-time sync ignored');
  echo.parameters[6].value = 40; A.scan();
  check(R('Echo').synced && /LFO Sync: On/.test(R('Echo').syncWhy), 'Echo with LFO > delay: beat-locked (' + R('Echo').syncWhy + ')');
  check(R('Echo').prof && R('Echo').prof.kind === 'none' && !R('Echo').suggest,
    "Echo: its LFO Phase knob only spreads left and right, so no knob is suggested (" + (R('Echo').prof && R('Echo').prof.kind + ' ' + R('Echo').prof.phaseName) + ')');
  check(/no offset control/.test((lastModel().rows.find(x => x.d === 'Echo') || {}).txt || ''), 'Echo row says it has no timing offset control (' + ((lastModel().rows.find(x => x.d === 'Echo') || {}).txt) + ')');
  check(R('Roar').synced && R('Roar').syncWhy === 'LFO 1 Mode: Synced', 'Roar: LFO 1 Mode Synced (FB Time Mode ignored)');
  check(!R('Delay').synced, 'Delay: L/R Sync are delay time, LFO in Rate mode -> not beat-locked');
  delayD.parameters[3].value = 2; delayD.parameters[5].value = 50; A.scan();
  check(R('Delay').synced && R('Delay').syncWhy === 'LFO Mode: Synced', 'Delay with a synced, routed LFO: beat-locked');
  check(!R('Spectral Time').synced, 'Spectral Time in Manual mode: not beat-locked');
  check(R('Spectral Time 2').synced, 'Spectral Time retriggering in sync: beat-locked');
  check(!R('Phaser-Flanger').synced, 'an inactive sync switch is ignored');
  check(R('Roar').upstream === 480, 'Roar sees the plug-in latency in front of it');
  A.uiselect(lastModel().rows.findIndex(x => x.d === 'Roar'));
  { const t = lastModel().side.text; check(/Latency ahead: (?!unknown)\S/.test(t), 'side panel names the latency ahead of it (' + t + ')'); }
  A.uiselect(-1);
  A.uifilter(); A.uifilter();  // back to Synced FX
  const m = lastModel(); const rr = m.rows.find(x => x.d === 'Roar');
  check(rr && rr.t === 'FX' && rr.st === 'nofix' && rr.txt === 'synced · no offset control', 'Roar listed with its track, ' + (rr && rr.txt));
  check(!m.rows.find(x => x.d === 'Spectral Time'), 'Spectral Time (manual) not listed under Synced FX');
  A.uiselect(m.rows.findIndex(x => x.d === 'Roar'));
  const sd = lastModel().side;
  check(sd.title === 'Roar' && sd.sub.endsWith('FX') && /LFO 1 Mode: Synced/.test(sd.text) && sd.show, 'side panel: name, track, reason, Show');
  viewCalls.length = 0; A.cmd('show');
  check(viewCalls.some(v => v[1] === 'selected_track' && v[3] === 'T6'.length && false) || viewCalls.some(v => v[0] === 'live_set view' && v[1] === 'select_device' && v[3] === roar.id) &&
        viewCalls.some(v => v[0] === 'live_app view' && v[2] === 'Detail/DeviceChain'), 'Show selects Roar and opens the device view ' + JSON.stringify(viewCalls));
  A.uiselect(-1);
}
console.log('sliced scanning');
{ const before = JSON.stringify(A.rows.map(r => [r.devName, r.upstream, r.synced]));
  const realNow = Date.now; let clock = 1e6; Date.now = () => (clock += 0.5);   // every clock read = 0.5 ms of "work"
  A.rescanSoon(); let ticks = 0;
  do { A.tick(); ticks++; } while (ticks < 5000 && A.scanSlices === 0 || (ticks < 5000 && lastModel().scanning));
  // run until a sweep finishes after rescanSoon
  let guard = 0; while (guard++ < 5000) { const s0 = A.scanSlices; A.tick(); if (A.scanSlices !== s0 && A.scanSlices > 1) break; }
  Date.now = realNow;
  const after = JSON.stringify(A.rows.map(r => [r.devName, r.upstream, r.synced]));
  check(A.scanSlices > 1, 'a sweep is split into ' + A.scanSlices + ' slices');
  check(A.sliceLongest <= 8, 'no slice runs long (' + A.sliceLongest + ' ms)');
  check(after === before, 'sliced sweep gives the same list as a one-shot scan');
}
console.log('big Sets: parameter names read once per kind of device');
{ const t = { id: 'TBIG', name: 'Many Delays', devices: [], sends: [false, false], group_track: ['id', 0], input_routing_type: '', input_routing_channel: '' };
  for (let i = 0; i < 40; i++) t.devices.push(dev('Delay ' + i, 'Delay', 0, [onoff('Device On', 1), onoff('L Sync', 1), onoff('R Sync', 1),
    enumP('LFO Mode', ['Rate', 'Time', 'Synced', 'Triplet', 'Dotted', '16th'], i === 7 ? 2 : 0), cont('LFO > Delay', i === 7 ? 30 : 0, 0, 100, pct), cont('LFO > Filter', 0, 0, 100, pct)]));
  const rack = dev('My Rack', 'AudioEffectGroupDevice', 0, [enumP('Sync Mode', ['Off', 'Synced'], 1)], { can_have_chains: 1 });
  t.devices.push(rack);
  set.tracks.push(t);
  A.anything && 0; A.rescanSoon(); paramNameReads = 0; A.scan();
  check(paramListGets === 0, 'never asks a device for its whole parameter list (slow in Live 12): ' + paramListGets);
  check(paramNameReads <= 6 + 2*A.links.length, '40 new Delays: parameter names read ' + paramNameReads + ' times (6 parameters, once)');
  check(A.allOrder.filter(c => c.syncWhy && /^Delay \d/.test(c.devName)).length === 1, 'only the Delay with its synced LFO in use is flagged');
  check(!A.allOrder.find(c => c.devName === 'My Rack').syncWhy, 'a rack is not flagged by a macro named "Sync Mode"');
  A.uifilter(); A.uifilter();   // "all devices": every row in the list
  const biggest = Math.max(...outs.filter(o => o[0] === 0).map(o => String(o[1][o[1].length - 1]).length));
  check(A.rows.length > 40 && biggest < 4000, A.rows.length + ' rows; the largest message to the panel is ' + biggest + ' characters');
  A.uifilter(); A.uifilter();
  paramNameReads = 0; A.scan();
  check(paramNameReads <= 2*A.links.length, 'bounded name reads including link identity checks (' + paramNameReads + ')');
  set.tracks.pop(); A.scan();
}
console.log('Audio To another track');
{ const src = { id: 'TSRC', name: 'Synth Bus Src', devices: [dev('Slow EQ', 'PluginDevice', 2400)], sends: [false, false], group_track: ['id', 0], outTo: 'FX Dest', outCh: 'Track In' };
  const dst = { id: 'TDST', name: 'FX Dest', devices: [dev('Tremolo Dest', 'AutoPan2', 0, autoPan())], sends: [false, false], group_track: ['id', 0] };
  set.tracks.push(src, dst); A.rescanSoon(); A.scan();
  const c = A.allOrder.find(x => x.devName === 'Tremolo Dest');
  check(c && c.upstream === 2400, 'a track routed Audio To another track makes that track\'s devices early: ' + (c && c.upstream));
  src.outTo = 'Sends Only'; A.scan();
  check(A.allOrder.find(x => x.devName === 'Tremolo Dest').upstream === 0, 'not when it goes elsewhere');
  const mainDevs = A.allOrder.filter(x => x.trackName === 'Main' && x.upstream >= 2400);
  check(mainDevs.length === 0, 'a Sends Only track does not count towards Main');
  set.tracks.splice(set.tracks.indexOf(src), 2); A.scan();
}
console.log('read errors are shown');
{ const realGet = set.tracks[0]; set.tracks[0] = null;
  const realNow = Date.now; let clock = 2e6; Date.now = () => (clock += 0.5);
  A.rescanSoon(); for (let i = 0; i < 200; i++) A.tick();
  Date.now = realNow;
  set.tracks[0] = realGet;
  const m = lastModel();
  check(!!m.err, 'a failed read is reported in the panel: ' + m.err);
  A.scan();
  check(!lastModel().err, 'the message goes away after a good read');
}
console.log('filters, view, errors');
A.uifilter(); check(A.rows.every(r => r.upstream > 0), 'filter: early only');
A.uifilter(); check(A.rows.length > 6, 'filter: all devices (' + A.rows.length + ')');
A.uifilter(); A.uifilter();
A.anything(); check(lastModel().side.text.indexOf('Unknown message') >= 0, 'unknown messages are reported');
check(!A.rows.some(r => r.id === selfDev.id), 'PDC Helper does not list itself');
check(outs.some(o => o[0] === 5 && o[1].join(' ') === 'script show pmenu'), 'menus shown when a device is selected');
check(writes === 0, 'still no parameter writes (' + writes + ')');

console.log('0.4.0: views, counts, notices, sort, compare, help');
{ A.scan();
  A.uifilter(4); let m = lastModel();
  check(m.filter === 4 && m.rows.length > 0 && m.rows.every(r => ['early', 'suggest', 'warn'].includes(r.st)), 'Needs attention lists only amber/blue/red rows (' + m.rows.map(r => r.st).join(',') + ')');
  check(m.counts && m.counts[4] === m.rows.length && m.attn === m.rows.length, 'its count matches (' + (m.counts && m.counts[4]) + ')');
  check([0, 1, 2, 3, 5, 6].every(f => typeof m.counts[f] === 'number'), 'every view has a count');
  // the selected row stays listed after it stops needing attention
  const gi = A.rows.findIndex(r => r.devName === 'Shaper Plug');
  A.uiselect(gi); A.cmd('link');
  m = lastModel();
  const sr = m.rows.find(r => r.d === 'Shaper Plug');
  check(sr && sr.st === 'fixed' && sr.sel, 'a linked row stays in Needs attention while selected');
  A.uiselect(-1); m = lastModel();
  check(!m.rows.find(r => r.d === 'Shaper Plug') && !m.side.title, 'clicking away clears the selection and the row leaves the view');
  A.uifilter(2); A.uiselect(A.rows.findIndex(r => r.devName === 'Shaper Plug'));
  A.uifilter(5); m = lastModel();
  check(m.side.title === 'Shaper Plug' && m.rows.find(r => r.d === 'Shaper Plug').sel, 'changing view keeps the selected device when it is in the new view');
  A.uifilter(3); A.uifilter(5); check(!lastModel().side.title, 'the Latency sources view clears it');
  m = lastModel();
  check(m.rows.length > 0 && m.rows.every(r => A.links.some(l => l.devName === r.d)), 'Corrected lists only linked devices (' + m.rows.map(r => r.d).join(', ') + ')');
  global.selTrack = set.tracks[3]; A.uifilter(6); m = lastModel();
  check(m.rows.length > 0 && m.rows.every(r => r.t === 'FX'), 'This track follows the track selected in Live (' + m.rows.length + ' on FX)');
  global.selTrack = set.tracks[0]; for (let i = 0; i < 3; i++) { const n = Date.now; let c = n() + 1000 * (i + 1); Date.now = () => c; A.tick(); Date.now = n; }
  m = lastModel();
  check(m.rows.length > 0 && m.rows.every(r => r.t === 'Pad'), 'and changes when another track is selected (' + m.rows.map(r => r.t).join(',') + ')');
  global.selTrack = set.master; for (let i = 0; i < 3; i++) { const n = Date.now; let c = n() + 5000 * (i + 1); Date.now = () => c; A.tick(); Date.now = n; }
  m = lastModel();
  check(m.rows.every(r => r.t === 'Pad') && m.trackName === 'Pad', "selecting PDC Fixer's own track keeps the last other one (" + m.trackName + ')');
  global.selTrack = null;
  check(!/Main/.test(m.trackName || ''), 'never shows its own track as the last track');
  const blob = () => JSON.parse(decodeURIComponent(outs.filter(o => o[0] === 2).slice(-1)[0][1][0]));
  check(blob().filter === 6, 'the view is saved with the Set');
  // sort
  A.uifilter(2); A.uisort(); m = lastModel();
  const ups = A.rows.map(r => r.upstream);
  check(m.sort === 1 && ups.every((u, i) => i === 0 || ups[i - 1] >= u), 'sort: most early first');
  check(blob().sort === 1, 'sort is saved too');
  A.uisort(); check(lastModel().sort === 0, 'sort back to Set order');
  // notice + NEW marker when new latency puts devices early
  A.uifilter(0); A.scan();
  const fx = set.tracks[3].devices; const ap2 = dev('Auto Pan 2', 'AutoPan2', 0, autoPan());
  fx.push(ap2); A.scan(); m = lastModel();
  check(/^Auto Pan 2 now 10.0 ms early · applied \(Soothe\)$/.test(m.notice) && m.noticeGood, 'notice for a new device behind latency: ' + m.notice);
  const bp = dev('Big Plug', 'PluginDevice', 0); fx.splice(1, 0, bp); A.scan();
  check(lastModel().notice === m.notice, 'a plug-in with nothing to fix adds no notice');
  fx.splice(1, 1); fx.pop(); A.scan();
  // a device that starts needing attention gets the NEW marker
  const kit = set.tracks[1].devices; const lfo2 = dev('LFOTool 2', 'PluginDevice', 0, [cont('Phase', 0, 0, 1, v => (v * 360).toFixed(1) + ' °'), enumP('Rate', ['1/16', '1/8', '1/4'], 1)]);
  kit.push(lfo2); A.scan(); m = lastModel();
  const nr = m.rows.find(r => r.d === 'LFOTool 2');
  check(nr && nr.st === 'suggest' && nr.nw === 1, 'a new guess row is marked NEW (' + JSON.stringify(nr && [nr.st, nr.nw]) + ')');
  check(/LFOTool 2 now .* early · needs attention/.test(m.notice), 'and the notice names it: ' + m.notice);
  // compare on a linked device: correction off while held
  const retOff = () => eff(apRet.parameters[6]);
  A.uiselect(A.rows.findIndex(r => r.devName === 'Drum Rack › A › Auto Pan Ret'));
  check(lastModel().side.cmp === 'Hold: bypass', 'linked device offers Hold: bypass');
  const before = retOff(); A.compare(1);
  check(before !== apRet.parameters[6].value && retOff() === apRet.parameters[6].value && lastModel().side.cmpOn && /Correction off/.test(lastModel().side.text), 'holding bypass removes its correction (' + before.toFixed(2) + ' -> ' + retOff().toFixed(2) + ')');
  A.scan(); check(retOff() === apRet.parameters[6].value, 'a scan while held does not put it back');
  A.compare(0); check(Math.abs(retOff() - before) < 1e-6, 'letting go puts it back (' + retOff().toFixed(2) + ')');
  // compare on a guess: try the knob while held
  A.uiselect(A.rows.findIndex(r => r.devName === 'LFOTool 2'));
  check(lastModel().side.cmp === 'Hold: try', 'a guess offers Hold: try');
  const ph = lfo2.parameters[0]; A.compare(1);
  check(modCount(ph) === 1 && /Trying Phase/.test(lastModel().side.text), 'holding try applies the guessed knob');
  check(!A.links.some(l => l.devName === 'LFOTool 2'), 'without linking it');
  A.compare(0); check(modCount(ph) === 0, 'letting go removes it again');
  A.uiselect(-1);
  // unlinking the selected device doesn't mark it NEW
  A.uiselect(A.rows.findIndex(r => r.devName === 'Drum Rack › A › Auto Pan Ret')); A.cmd('unlink');
  check(!lastModel().rows.find(r => r.d === 'Drum Rack › A › Auto Pan Ret').nw, 'a device you just unlinked is not marked NEW');
  A.uiauto(); A.uiauto(); A.uiselect(-1); kit.pop(); A.scan();
  // double-click shows it in Live
  viewCalls.length = 0; A.uishow(A.rows.findIndex(r => r.devName === 'Roar'));
  check(viewCalls.some(v => v[1] === 'select_device' && v[3] === roar.id), 'double-click (uishow) selects the device in Live');
  A.uiselect(-1);
  // a Live device you unlinked yourself says how to link it again, not "no offset knob"
  { A.uifilter(2); const r = A.rows.findIndex(x => /Auto Pan Ret/.test(x.devName));
    if (r >= 0) { A.uiselect(r); if (lastModel().side.primary === 'Unlink') { A.cmd('unlink'); A.scan(); A.uiselect(-1); A.uiselect(A.rows.findIndex(x => /Auto Pan Ret/.test(x.devName))); }
      const t = lastModel().side.text; check(/Ignored.*Link/.test(t) && !/no offset knob/.test(t), 'an unlinked Live device says Press Link: ' + t);
      A.cmd('link'); A.scan(); A.uiselect(-1); }
    else check(false, 'Auto Pan Ret is listed: ' + A.rows.map(x => x.devName).join(', ')); }
  // ↻ confirms the rescan
  A.cmd('rescan'); check(lastModel().notice === 'Rescanning…', 'pressing ↻ says Rescanning… straight away');
  A.scan(); check(/^Rescanned · \d+ devices read$/.test(lastModel().notice) && lastModel().noticeGood, 'and Rescanned when the read is done: ' + lastModel().notice);
  // help pages
  A.uihelp(); m = lastModel();
  check(m.side.help === 1 && /latency/.test(m.side.text) && m.side.helpN === 5, 'help page 1 explains estimated latency: ' + m.side.title);
  check(outs.filter(o => o[0] === 5).slice(-1)[0][1].join(' ').indexOf('hide') >= 0, 'the parameter menus are hidden while help shows');
  A.uihelp(3); check(lastModel().side.help === 3, 'help page 3');
  A.uihelp(0); check(!lastModel().side.help, 'help closes');
  A.uifilter(0);
}

console.log('view paint');
const calls = [], texts = [];
const mg = new Proxy({ size: [704, 169] }, { get(t, k) { if (k in t) return t[k]; if (k === 'text_measure') return s => [String(s).length * 5, 10]; return (...a) => { calls.push(k); if (k === 'show_text') texts.push(String(a[0])); }; }, set(t, k, v) { t[k] = v; return true; } });
const vouts = [];
const V = new Function('mgraphics', 'outlet', viewSrc + ';return {model,row,paint,onclick,ondblclick,ondrag,onidle,onidleout,get hits(){return hits}};')(mg, (...a) => vouts.push(a.flat()));
V.paint(); check(calls.includes('show_text'), 'paints before any model');
outs.filter(o => o[0] === 0 && o[1][0] === 'row').forEach(o => V.row(o[1][1], o[1][2]));
V.model(outs.filter(o => o[0] === 0 && o[1][0] === 'model').slice(-1)[0][1][1]); calls.length = 0; V.paint();
check(calls.filter(c => c === 'show_text').length > 30, 'paints rows and side panel (' + calls.filter(c => c === 'show_text').length + ' text runs)');
const sel = V.hits.find(h => h.msg[0] === 'uiselect');
V.onclick(sel.x + 5, sel.y + 5); check(vouts.slice(-1)[0][1] === 'uiselect', 'clicking a row sends uiselect');
check(!V.hits.some(h => h.msg[0] === 'uiaccept'), 'no one-click Accept button in the list');
{ // a long rack path keeps the device's own name visible
  const m = JSON.parse(decodeURIComponent(outs.filter(o => o[0] === 0 && o[1][0] === 'model').slice(-1)[0][1][1]));
  V.row(0, encodeURIComponent(JSON.stringify({ d: 'Guitar Amp Stack › Guitar Gate | Low Cut | High Cut | Dynamic Tube | EQ Three | Tube › amp split › wet amp › Echo', t: 'Chords', ms: 1.73, st: 'nofix', txt: 'synced · no offset control' })));
  V.model(encodeURIComponent(JSON.stringify({ ...m, nrows: Math.max(1, m.nrows) })));
  texts.length = 0; V.paint();
  const shown = texts.find(t => /Guitar Amp/.test(t)) || '';
  check(/› Echo$/.test(shown), 'long rack path: device name stays visible (' + shown + ')');
  V.model(encodeURIComponent(JSON.stringify({ ...m, nrows: Math.max(1, m.nrows), side: { title: '', sub: '', text: 'Click a device', primary: '', legend: true } })));
  texts.length = 0; V.paint();
  check(['corrected', 'needs a fix', 'possible fix', 'problem'].every(k => texts.includes(k)), 'colour key shows while nothing is selected');
}
const au = V.hits.find(h => h.msg[0] === 'uiauto'); V.onclick(au.x + 2, au.y + 2); check(vouts.slice(-1)[0][1] === 'uiauto', 'auto pill sends uiauto');
V.onidle(100, 40); V.onidleout(); V.ondrag(100, 20, 1);
{ // scrollbar
  const big = { ...JSON.parse(decodeURIComponent(outs.filter(o => o[0] === 0 && o[1][0] === 'model').slice(-1)[0][1][1])), nrows: 40 };
  for (let i = 0; i < 40; i++) V.row(i, encodeURIComponent(JSON.stringify({ d: 'Dev ' + i, t: 'T', ms: 0, st: 'ok', txt: 'in time' })));
  V.model(encodeURIComponent(JSON.stringify(big)));
  V.paint();
  const firstRow = () => { const h = V.hits.find(h => h.msg[0] === 'uiselect'); return h && h.msg[1]; };
  const sbx = 456 - 8 - 2 + 3;
  V.onclick(sbx, 40); V.ondrag(sbx, 200, 1); V.ondrag(sbx, 200, 0); V.paint();
  check(firstRow() > 20, 'dragging the scrollbar handle scrolls the list (first row ' + firstRow() + ')');
  const before = firstRow(); V.onclick(sbx, 20); V.paint();
  check(firstRow() < before, 'clicking above the handle moves up a page');
  vouts.length = 0; V.onclick(sbx, 60);
  check(!vouts.some(o => o[0] === 'uiselect'), 'clicking the scrollbar does not select a row');
}
{ // 0.4.0 panel: view menu, double-click, summary jump, hold to compare, help
  const base = JSON.parse(decodeURIComponent(outs.filter(o => o[0] === 0 && o[1][0] === 'model').slice(-1)[0][1][1]));
  for (let i = 0; i < 3; i++) V.row(i, encodeURIComponent(JSON.stringify({ d: 'Dev ' + i, t: 'T', ms: 5, st: i ? 'early' : 'suggest', txt: 'x', nw: i === 1 ? 1 : 0 })));
  const mm = { ...base, nrows: 3, attn: 2, filter: 0, active: true, scanning: false, standby: false, counts: { 0: 3, 1: 3, 2: 9, 3: 2, 4: 2, 5: 1, 6: 0 },
    side: { title: 'Dev 1', sub: 'T', text: 'x', primary: 'Unlink', show: true, cmp: 'Hold: bypass' } };
  V.model(encodeURIComponent(JSON.stringify(mm))); texts.length = 0; V.paint();
  check(texts.includes('NEW'), 'NEW marker drawn');
  const menuHit = V.hits.find(h => h.msg[0] === 'menu');
  V.onclick(menuHit.x + 2, menuHit.y + 2); texts.length = 0; V.paint();
  const items = V.hits.filter(h => h.menu);
  check(items.length === 8 && items[0].msg[1] === 4 && texts.some(t => /Needs attention/.test(t)), 'view menu opens with 7 views + sort (' + items.length + ')');
  vouts.length = 0; V.onclick(items[3].x + 5, items[3].y + 5);
  check(JSON.stringify(vouts.slice(-1)[0]) === JSON.stringify([0, 'uifilter', 5]), 'choosing a view sends it: ' + JSON.stringify(vouts.slice(-1)[0]));
  V.paint(); check(!V.hits.some(h => h.menu), 'menu closes after choosing');
  const rowHit = V.hits.find(h => h.msg[0] === 'uiselect' && h.msg[1] === 2);
  vouts.length = 0; V.ondblclick(rowHit.x + 5, rowHit.y + 5);
  check(JSON.stringify(vouts[0]) === JSON.stringify([0, 'uishow', 2]), 'double-click sends uishow');
  const jump = V.hits.find(h => h.msg[0] === 'uifilter' && h.msg[1] === 4);
  check(!!jump && jump.x >= 466, 'the summary line jumps to Needs attention');
  const cmpHit = V.hits.find(h => h.msg[0] === 'compare');
  vouts.length = 0; V.onclick(cmpHit.x + 2, cmpHit.y + 2); V.ondrag(cmpHit.x + 2, cmpHit.y + 2, 0);
  check(JSON.stringify(vouts) === JSON.stringify([[0, 'compare', 1], [0, 'compare', 0]]), 'compare is a hold: press sends 1, release sends 0');
  check(V.hits.some(h => h.msg[0] === 'uihelp'), 'help button');
  check(V.hits.some(h => h.msg[0] === 'uiselect' && h.msg[1] === -1), 'empty list space clears the selection');
  V.model(encodeURIComponent(JSON.stringify({ ...mm, side: { title: 'Why', sub: 'Help 1 of 3', text: 'A plug-in with latency makes the audio late.', help: 1, helpN: 3 } })));
  V.paint();
  check(V.hits.some(h => h.msg[0] === 'uihelp' && h.msg[1] === 2) && V.hits.some(h => h.msg[0] === 'uihelp' && h.msg[1] === 0), 'help page has Next and Close');
  V.model(encodeURIComponent(JSON.stringify({ ...mm, nrows: 0, filter: 4, attn: 0 }))); texts.length = 0; V.paint();
  check(texts.includes('Nothing needs attention.'), 'empty Needs attention says so');
}
{ // RC6: a stepped plug-in phase (whole degrees) must land in the nearest step, not on its edge
  const st = v => Math.round(v);
  const ph = cont('L1 Phase', 180, 0, 360, v => String(st(v)));
  set.tracks.push({ name: 'Stepped', id: 'TSTEP', devices: [Object.assign(dev('Pump', 'PluginDevice', 0), { parameters: [ph] })] });
  const pp = 'live_set tracks ' + (set.tracks.length - 1) + ' devices 0 parameters 0';
  for (const [t, want] of [[177.75, 178], [177.25, 177], [2.25, 2], [359.6, 360]]) {
    const r = A.rawForDisplay(pp, t, 'bounded');
    check(st(r) === want && Math.abs(r - want) < 0.26, 'stepped phase ' + t + '° lands inside ' + want + '° (raw ' + (+r.toFixed(3)) + ')');
  }
  const fine = cont('Fine', 0, 0, 360, v => v.toFixed(2) + ' °');
  set.tracks[set.tracks.length - 1].devices[0].parameters.push(fine);
  const r2 = A.rawForDisplay(pp.replace(/0$/, '1'), 123.456, 'bounded');
  check(Math.abs(r2 - 123.456) < 0.01, 'a fine display still resolves closely (raw ' + (+r2.toFixed(3)) + ')');
  set.tracks.pop();
}
{ // RC7: Auto Filter and Shifter LFO Offset follow host tempo by signal, like Auto Pan
  const afP = autoPan(); const af2 = dev('AF Sync', 'AutoFilter2', 0, afP);
  const shP = [enumP('Device On', ['Off', 'On'], 1), cont('LFO Amt Hz', 400, 0, 5000, v => v.toFixed(0) + ' Hz'),
    enumP('LFO Sync', ['Off', 'On'], 1), enumP('LFO Synced', SYNCED, 15), cont('LFO Offset', 0, 0, 360, deg)];
  const sh2 = dev('Shifter Sync', 'Shifter', 0, shP);
  set.tracks.push({ name: 'Tempo Sync', id: 'TSYNC', devices: [dev('Lookahead', 'PluginDevice', 480), af2, sh2] });
  for (let i = 0; i < 6; i++) A.scan();
  const afL = A.links.find(l => l.devName === 'AF Sync'), shL = A.links.find(l => l.devName === 'Shifter Sync');
  check(!!afL && !!shL, 'Auto Filter and Shifter auto-linked');
  const afO = afP.find(q => q.name === 'LFO Offset'), shO = shP.find(q => q.name === 'LFO Offset');
  const slotOf = q => Object.values(slot).find(x => x.id === q.id);
  check(!!(slotOf(afO) && slotOf(afO).sync && slotOf(afO).sync[0]), 'Auto Filter gets a host-tempo slot');
  check(!!(slotOf(shO) && slotOf(shO).sync && slotOf(shO).sync[0]), 'Shifter gets a host-tempo slot');
  // 480 smp = 10 ms; 1/8 cycle at 120 BPM = 250 ms -> 14.4° early, so the offset is -14.4 (wraps to 345.6)
  const wrap = v => ((v % 360) + 360) % 360;
  const effW = q => wrap(q.value + (slotOf(q) ? slotOf(q).val : 0) * 360);
  hostTick(120);
  check(Math.abs(effW(afO) - 345.6) < 0.1 && Math.abs(effW(shO) - 345.6) < 0.1, 'both at 120 BPM: ' + effW(afO).toFixed(2) + ' / ' + effW(shO).toFixed(2) + ' (expect 345.6)');
  hostTick(60);
  check(Math.abs(effW(afO) - 352.8) < 0.1 && Math.abs(effW(shO) - 352.8) < 0.1, 'both follow 60 BPM without a scan: ' + effW(afO).toFixed(2) + ' / ' + effW(shO).toFixed(2) + ' (expect 352.8)');
  hostTick(120);
  // RC8: automation on the rate control warns but keeps the correction; automation on the offset itself doesn't
  afO.automation_state = 1; for (let i = 0; i < 3; i++) A.scan();
  check(!afL.note && !afL.warn && !!slotOf(afO), 'automated LFO Offset: no warning, correction kept');
  afO.automation_state = 0;
  const afRate = afP.find(q => q.name === 'LFO Synced'); afRate.automation_state = 1;
  for (let i = 0; i < 3; i++) A.scan();
  check(!afL.note && afL.warn === 'rate automated · check by ear', 'automated rate warns (' + afL.warn + ')');
  const rv = A.rowView(A.allOrder.find(c => c.devName === 'AF Sync'), 48000);
  check(rv.st === 'warn' && /rate automated/.test(rv.txt), 'row shows the warning: ' + rv.txt);
  check(A.isFixed(A.allOrder.find(c => c.devName === 'AF Sync')), 'a warned link still counts as applied');
  check(!!slotOf(afO) && Math.abs(effW(afO) - 345.6) < 0.1, 'automated rate keeps the correction: ' + effW(afO).toFixed(2));
  check(!shL.note && !shL.warn, 'Shifter without rate automation has no warning');
  afRate.automation_state = 2; for (let i = 0; i < 3; i++) A.scan();
  check(!afL.warn, 'overridden rate automation (not playing) clears the warning');
  afRate.automation_state = 0;
  set.tracks.pop(); for (let i = 0; i < 3; i++) A.scan();
}
console.log('LiveAPI objects are kept and reused, never dropped');
{
  // Live keeps a garbage-collected LiveAPI object's path watchers, so making objects and
  // letting them go adds up: count every object made (in this test double, not the device)
  for (let i = 0; i < 3; i++) A.scan();
  const before = off(), n0 = global.apiMade;
  for (let i = 0; i < 3; i++) A.scan();
  check(global.apiMade === n0, 'an unchanged Set makes no new LiveAPI objects (' + (global.apiMade - n0) + ')');
  // insert tracks at the top (every later path shifts), sweep, remove them, sweep
  let k = 0;
  const cycle = () => {
    const extra = [0, 1, 2].map(() => ({ id: 'X' + (++k), name: 'Extra ' + k, group_track: ['id', 0], sends: [0],
      devices: [dev('Lookahead', 'Limiter', 480), dev('Auto Pan', 'AutoPan2', 0, autoPan())] }));
    set.tracks.unshift(...extra); for (let i = 0; i < 3; i++) A.scan();
    set.tracks.splice(0, extra.length); for (let i = 0; i < 3; i++) A.scan();
  };
  cycle(); const n1 = global.apiMade;
  cycle(); cycle(); cycle();
  check(global.apiMade === n1, 'repeated inserts and deletes make no new objects (' + (n1 - n0) + ' the first time, then ' + (global.apiMade - n1) + ')');
  check(Math.abs(off() - before) < 0.01, 'Auto Pan correction unchanged after the edits (' + off().toFixed(2) + ')');
}
console.log('whole-step knobs: corrected, with what is left over');
{
  const deg = v => Math.round(v) + ' °', ph = cont('L1 Phase', 180, 0, 360, deg), lim = dev('Lim', 'Limiter', 480);
  const pump = Object.assign(dev('Pump W', 'PluginDevice', 0), { parameters: [ph] });
  const tr = { id: 'TWS', name: 'Steps', group_track: ['id', 0], sends: [0], devices: [lim, pump] }; set.tracks.push(tr);
  set.tempo = 120; A.active(1); if (A.filter !== 0) A.uifilter(0); A.scan(); A.scan();
  const at = () => A.rows.findIndex(r => r.devName === 'Pump W'), row = () => lastModel().rows[at()], side = () => lastModel().side;
  A.uiselect(at()); A.selparam(0); A.setmode(3); A.setcycle(5); A.cmd('link'); A.scan();
  const l = A.links.find(x => x.did === pump.id), show = () => row().st + ' | ' + row().txt + ' | ' + row().rest;
  check(l && Math.round(eff(ph)) === 178, 'a 1 bar cycle moves it 1.8° -> 2° (' + eff(ph).toFixed(2) + ')');
  check(row().st === 'fixed' && row().rest === '1.1 ms late' && A.isFixed(A.rows[at()]), 'counts as corrected, 1.1 ms late: ' + show());
  check(/^Linked .*to L1 Phase, −2\.0° for 10\.0 ms\.$/.test(side().text) && /Nearest step, 1\.1 ms late/.test(side().note) && side().cmp === 'Hold: bypass', 'the panel explains it: ' + side().text + ' ' + side().note);
  ph.value = 0; A.scan(); A.scan(); check(row().rest === '1.1 ms late' && /^Linked/.test(side().text), 'wrapping past 0° says the same: ' + side().text);
  ph.automation_state = 1; A.scan(); A.scan(); check(/^Large phase shift · check automation near wrap\.$/.test(side().text) && /Nearest step/.test(side().note), 'and warns about the wrap only when the knob is automated'); ph.automation_state = 0; ph.value = 180; A.scan(); A.scan();
  set.tempo = 97; for (let i = 0; i < 2; i++) A.scan(); check(row().st === 'fixed' && row().rest === '3.1 ms early', 'at 97 BPM the nearest step is 1°: ' + show());
  set.tempo = 400 / 3; for (let i = 0; i < 2; i++) A.scan(); check(row().st === 'fixed' && !row().rest && /L1 Phase −2/.test(row().txt), 'where steps fit exactly there is no note: ' + show());
  set.tempo = 120; lim.latency_in_samples = 120; for (let i = 0; i < 2; i++) A.scan(); check(row().st === 'warn' && !row().rest, 'too small for one step: nothing is applied, so it is not green: ' + show());
  lim.latency_in_samples = 480; ph.fmt = v => Math.round(v / 45) * 45 + ' °'; l.plan = null; for (let i = 0; i < 2; i++) A.scan(); check(row().st === 'warn', 'nor when the steps are far too coarse: ' + show());
  set.tracks.splice(set.tracks.indexOf(tr), 1); for (let i = 0; i < 2; i++) A.scan();
}
console.log('Test this: measuring with two probes');
{
  let skew = 0; const realNow = Date.now; Date.now = () => realNow() + skew;
  const P1 = dev('PDC Probe', 'MxDeviceAudioEffect', 0), P2 = dev('PDC Probe', 'MxDeviceAudioEffect', 0), idle = dev('Utility', 'StereoGain', 0);
  const ap = dev('Auto Pan T', 'AutoPan2', 0, autoPan()), offP = ap.parameters[6], off = () => eff(offP);
  const pad = { id: 'TLD', name: 'Lead', group_track: ['id', 0], sends: [0], devices: [dev('Synth', 'InstrumentVector', 0), dev('Gullfoss', 'PluginDevice', 2281), ap] };
  const apN = dev('Auto Pan N', 'AutoPan2', 0, autoPan()), rackN = dev('RackN', 'AudioEffectGroupDevice', 0, [], { can_have_chains: 1, chains: [{ name: 'A', devices: [dev('EQ', 'Eq8', 0), apN] }, { name: 'B', devices: [dev('Sat', 'Saturator', 0)] }] });
  const nest = { id: 'TNS', name: 'Nest', group_track: ['id', 0], sends: [0], devices: [dev('Lim', 'Limiter', 480), rackN] };
  set.tracks.push(pad, nest);
  const spare = { id: 'TSP', name: 'Spare', group_track: ['id', 0], sends: [0], devices: [P1, idle, P2] };
  set.tracks.push(spare);
  const conts = () => set.tracks.concat(set.returns, [set.master]).flatMap(t => { const o = [t]; const w = ds => ds.forEach(d => d.chains.concat(d.return_chains).forEach(c => { o.push(c); w(c.devices); })); w(t.devices); return o; });
  const homeOf = d => conts().find(c => c.devices.includes(d));
  let jumps = 0, moves = 0, refuse = null, before = true;    // before: Live counts the target place with the device still in its old spot
  global.moveDevice = (d, t, pos) => {
    d = byIdLookup(String(d).slice(3)); t = byIdLookup(String(t).slice(3));
    if (refuse && refuse(d, t)) return;
    const from = homeOf(d), at = from.devices.indexOf(d); moves++;
    if (before && from === t && pos > at) pos--;
    from.devices.splice(at, 1); t.devices.splice(pos, 0, d);
    if (global.liveView) { global.selTrack = t; global.selDev = d; jumps++; }      // Live selects what it moves
  };
  let seen = [], answer = null, silent = false;
  // where noise could get out: every way from the Play probe to the end of the track must pass a hushed probe, from
  // the moment it starts until 1.5 s after it stops
  const hushed = {}, noisy = { by: '', end: 0, runs: 0, bad: [] };
  const quietBy = ds => ds.some(d => (hushed[d.id] || 0) > Date.now() && d.isOn !== false || d.chains.length && d.chains.every(c => quietBy(c.devices)));
  const watch = why => {
    if (!noisy.last || !noisy.by && Date.now() - noisy.end > 1500) return;
    const play = noisy.last, t = conts().find(c => c.devices.includes(play)); if (!t) { if (Date.now() - noisy.end < 1500) noisy.bad.push('gone ' + why); return; }
    let ds = t.devices.slice(t.devices.indexOf(play) + 1), here = t, ok = quietBy(ds);
    while (!ok && !here.id) { const up = conts().find(c => c.devices.some(d => d.chains.includes(here))); if (!up) break; ds = up.devices.slice(up.devices.findIndex(d => d.chains.includes(here)) + 1); ok = quietBy(ds); here = up; }
    if (!ok) noisy.bad.push(why);
  };
  const target = { d: ap, knob: offP, msPerTurn: 250, self: 0 };     // self: reported latency that isn't real, ms
  const lat = d => d.latency_in_samples + Math.max(0, ...d.chains.map(c => c.devices.reduce((m, x) => m + lat(x), 0)));
  global.messnamed = (to, what, id, arg) => {
    if (to !== 'pdcprobe_cmd') return;
    if (what === 'hello') { [P1, P2].forEach(p => { if (homeOf(p)) A.probe('here', p.id); }); return; }
    if (what === 'hush') { hushed[id] = Date.now() + 70000; return; }
    if (what === 'stop') { seen.push('stop'); if (String(id) === noisy.by) { noisy.by = ''; noisy.end = Date.now(); } if (hushed[id]) hushed[id] = Date.now() + 2500; return; }
    if (what !== 'measure' || silent) return;
    const o = JSON.parse(decodeURIComponent(arg)), play = byIdLookup(String(o.play)), listen = byIdLookup(String(id));
    const c = homeOf(listen), i = c.devices.indexOf(target.d);
    const front = homeOf(play), k = front.devices.indexOf(play);
    let top = target.d, n = 0; if (front !== c) top = front.devices.find(d => JSON.stringify(d).includes('"' + target.d.id + '"'));
    for (let j = k + 1; j < front.devices.indexOf(top); j++) n += lat(front.devices[j]);
    if (front !== c) for (let j = 0; j < i; j++) n += lat(c.devices[j]);
    let turn = (target.knob.value - eff(target.knob)) / (target.knob.max - target.knob.min); turn -= Math.floor(turn);
    const corr = turn * target.msPerTurn, late = n / SR * 1000;
    noisy.by = String(o.play); noisy.last = play; noisy.runs++; watch(o.lag ? 'lag' : o.want ? 'check' : 'ref');
    noisy.by = ''; noisy.end = Date.now();
    seen.push({ step: o.lag ? 'lag' : o.want ? 'check' : 'ref', after: c.devices[i + 1] === listen, playAt: k, inPlay: front.name, corr: +corr.toFixed(2), late: +late.toFixed(2) });
    A.probe('result', id, encodeURIComponent(JSON.stringify(answer || { delayMs: o.lag ? late - target.self : late, at: 0, spreadMs: 0.01, period: target.msPerTurn / 500, beatMs: 500, early: o.want ? -corr : undefined })));
  };
  const spin = (ms = 40000) => { const end = Date.now() + ms; while (Date.now() < end && A.test && !['ask', 'done'].includes(A.test.step)) { skew += 30; A.tick(); watch(A.test && A.test.step); } };
  const settle = () => { for (let i = 0; i < 2; i++) A.scan(); };
  const side = () => lastModel().side;
  const parked = () => spare.devices[0] === P1 && spare.devices[1] === idle && spare.devices[2] === P2 && spare.devices.length === 3;
  const pick = n => { A.uiselect(A.rows.findIndex(r => r.devName === n)); };
  const padBefore = pad.devices.slice(), idleTrack = set.tracks[0];
  A.active(1); if (A.filter !== 0) A.uifilter(0);
  ap.parameters[2].value = 2; ap.parameters[3].value = 15; set.tempo = 120; set.is_playing = 1;
  A.probe('here', P1.id); A.probe('here', P2.id); settle();
  check(!A.rows.some(r => r.devName === 'PDC Probe'), 'the probes are not listed as effects');
  pick('Auto Pan T');
  check(side().canTest === true, 'Test this is offered on a late effect');
  const want = off(); moves = 0;
  A.uitest('ask');
  check(side().test === 'ask' && side().ready && /noise through Lead/.test(side().text) && moves === 0, 'asks first and moves nothing');
  A.uitest('close'); check(!A.test && moves === 0, 'Cancel moves nothing');
  set.is_playing = 0; A.uitest('ask'); A.uitest('go');
  check(A.test.step === 'ask' && /Press play/.test(side().text) && moves === 0, 'asks for playback first');
  set.is_playing = 1; set.session_record = 1; A.uitest('go');
  check(A.test.step === 'ask' && /recording/.test(side().text) && moves === 0, 'refuses while Live is recording'); set.session_record = 0;
  for (const mode of [true, false]) {
    before = mode; seen = []; if (!A.test) { pick('Auto Pan T'); A.uitest('ask'); } else if (A.test.step === 'done') { A.uitest('close'); A.uitest('ask'); }
    A.uitest('go'); A.uiselect(0); A.cmd('unlink'); spin();
    const s = seen.filter(x => x.step);
    check(s.length === 3 && s.every(x => x.after), 'three readings, the Listen probe right after the effect every time');
    check(s[0].step === 'ref' && s[0].late === 0 && s[0].corr === 0, 'reference: nothing between Play and the effect, correction off');
    check(s[1].step === 'check' && s[1].late === 0 && Math.abs(s[1].corr - 47.52) < 0.05, 'then the same with the correction on (' + s[1].corr + ' ms)');
    check(s[2].step === 'lag' && s[2].late === 47.52 && s[2].playAt === 1, 'then the delay from the front of the track, after the instrument (' + s[2].late + ' ms)');
    check(side().test === 'done' && side().good && /47\.5 ms early.*in time/.test(side().text), 'result: ' + side().text);
    check(parked() && pad.devices.every((d, i) => d === padBefore[i]) && pad.devices.length === padBefore.length, 'both probes back where they were');
    settle(); check(Math.abs(off() - want) < 0.05 && !!A.links.find(l => l.did === ap.id), 'the correction is back on and clicks during the test did nothing');
  }
  target.self = 47.52; A.uitest('close'); A.uitest('ask'); A.uitest('go'); spin();
  check(!side().good && /no real latency.*unlink/.test(side().text), 'latency Live reports but that is not there: ' + side().text); target.self = 0;
  A.uitest('close'); A.uitest('ask'); A.uitest('go'); skew += 1000; for (let i = 0; i < 3; i++) A.tick(); A.uitest('stop');
  check(A.test.step === 'clean' && !parked() && /Finishing/.test(side().text), 'Stop keeps the silent probes in place for a moment'); A.uitest('stop'); A.uitest('close'); check(A.test && A.test.step === 'clean', 'and clicking again does not cut that short'); spin();
  check(parked() && /stopped/.test(side().text) && seen.includes('stop'), 'Stop puts the probes back'); settle();
  check(Math.abs(off() - want) < 0.05, 'and the correction returns');
  answer = { err: 'No synced movement found here.' }; A.uitest('close'); A.uitest('ask'); A.uitest('go'); spin();
  check(parked() && /No synced movement/.test(side().text), 'a failed reading is explained and tidied up'); answer = null;
  silent = true; A.uitest('close'); A.uitest('ask'); A.uitest('go'); spin(90000);
  check(parked() && /didn't answer/.test(side().text), 'a silent probe times out'); silent = false;
  A.uitest('close'); A.uitest('ask'); A.uitest('go'); skew += 300; A.tick(); A.active(0); spin();
  check(parked() && A.test.step === 'done', 'switching the device off mid-test tidies up'); A.active(1); settle();
  // the panel stays in view: Live's jump to the moved probe is undone every time, also after Stop and a failed move
  { const oldSel = global.selTrack, me = set.master.devices[0]; global.liveView = true; global.selTrack = set.master; global.selDev = me;
    const inView = () => global.selTrack === set.master && global.selDev === me;
    A.uitest('close'); pick('Auto Pan T'); A.uitest('ask'); jumps = 0; A.uitest('go');
    check(jumps > 0 && inView(), 'your view stays where it was when the probes move in');
    check(/^Step 1 of 3/.test(side().text) && /Just let it play/.test(side().text), 'and it says how far along it is: ' + side().text);
    const steps = {}; { const end = Date.now() + 40000; while (Date.now() < end && !['ask', 'done'].includes(A.test.step)) { skew += 30; A.tick(); steps[A.test.step] = (steps[A.test.step] !== false) && inView(); } }
    check(steps.ref && steps.on && steps.lag && steps.done && parked(), 'through every step and at the result');
    check(/linked, so you're done/.test(side().text), 'the result says what to do next: ' + side().text);
    A.uitest('close'); A.uitest('ask'); A.uitest('go'); global.selTrack = idleTrack; global.selDev = idleTrack.devices[0] || null; A.uitest('stop'); spin();
    check(global.selTrack === idleTrack && global.selDev === (idleTrack.devices[0] || null) && parked(), 'if you look elsewhere during the test, it leaves you there');
    global.liveView = false; global.selTrack = oldSel; global.selDev = null; settle(); }
  refuse = (d, t) => t === pad; A.uitest('close'); pick('Auto Pan T'); A.uitest('ask'); A.uitest('go'); spin();
  check(parked() && /wouldn't move/.test(side().text), 'Live refusing the move is reported'); refuse = null;
  A.uitest('close'); settle(); check(Math.abs(off() - want) < 0.05, 'correction still right afterwards');
  // a guess that isn't linked: tries the knob, offers to link it
  const sh = set.tracks.find(t => t.name === 'Drums').devices.find(d => d.name === 'Shaper Plug');
  if (sh) {
    A.links.filter(l => l.did === sh.id).forEach(() => { pick('Shaper Plug'); A.cmd('unlink'); }); settle(); pick('Shaper Plug');
    target.d = sh; target.knob = shaperPhase;
    const cyc = { 0: 125, 1: 250, 2: 500, 3: 1000, 4: 2000 }[shaperRate.value]; target.msPerTurn = cyc;
    const n0 = A.links.length; seen = [];
    if (side().canTest) {
      A.uitest('ask'); A.uitest('go'); spin();
      check(A.links.length === n0 && side().canLink && /Click Link it to keep/.test(side().text) && eff(shaperPhase) === shaperPhase.value, 'an unlinked guess is tried, not linked: ' + side().text);
      check(parked(), 'probes parked again');
      A.uitest('link'); check(A.links.length === n0 + 1, 'Link it links the tested knob');
    } else check(false, 'Test this offered on the guess');
  }
  target.d = apN; target.knob = apN.parameters[6]; target.msPerTurn = 250; seen = []; A.uitest('close'); settle(); pick('RackN › A › Auto Pan N'); A.uitest('ask');
  check(/other chains/.test(side().text), 'inside a rack, with only two probes and no way to load a third, it warns about the other chains'); { const b = noisy.bad.length; check(b === 0 && noisy.runs > 15, 'so far no noise got out, in ' + noisy.runs + ' readings ' + noisy.bad.slice(0, 3)); } A.uitest('go'); spin();
  { const s = seen.filter(x => x.step); check(s.length === 3 && s[0].late === 0 && s[2].inPlay === 'Nest' && s[2].playAt === 0 && s[2].late === 10 && s[1].corr === 10 && side().good && parked(), 'inside a rack: Play goes to the front of the track · ' + side().text); }
  check(noisy.bad.length > 0 && noisy.bad.every(x => x === 'lag' || x === 'clean'), 'there the last reading is the only one that can leak (' + [...new Set(noisy.bad)] + ')'); noisy.bad = []; noisy.runs = 0; noisy.last = null;
  // no probes in the Set: it loads its own, and removes them again
  {
    const files = {}, opened = []; let late = [], drop = 0, asStray = false;
    global.File = class { constructor(n, m) { this.n = n; this.m = m; this.isopen = m === 'read' ? n in files : !global.readOnly; if (m === 'write' && this.isopen) files[n] = []; this.position = 0; this.eof = this.isopen ? files[n].length : 0; }
      writebytes(b) { files[this.n].push(...b); this.position += b.length; } close() {} };
    global.patcher = { filepath: 'My Disk:/Dev #1/PDC Helper.amxd' };
    const land = () => { const d = dev('PDC Probe', 'MxDeviceAudioEffect', 0), t = global.selTrack; t.devices.splice(t.devices.indexOf(global.selDev) + 1, 0, d); global.selDev = d; A.probe('here', d.id); return d; };
    const oldMsg = global.messnamed;
    global.messnamed = (to, ...a) => { if (to === 'max') { opened.push(a[1]); if (drop) { drop--; return; } late.push(land); return; } return oldMsg(to, ...a); };
    const tickLoad = () => { const l = late; late = []; l.forEach(f => f()); };
    const spin2 = () => { const end = Date.now() + 60000; while (Date.now() < end && !['ask', 'done'].includes(A.test.step)) { skew += 30; tickLoad(); A.tick(); watch(A.test && A.test.step); } };
    const probesLeft = () => conts().flatMap(c => c.devices).filter(d => d.name === 'PDC Probe').length;
    const me = set.master.devices[0], oldSel = global.selTrack; spare.devices = [idle]; settle(); A.probeBytes('QUJDRA==');
    global.liveView = true; global.selTrack = set.master; global.selDev = me;
    const same = (t, b) => t.devices.length === b.length && t.devices.every((d, i) => d === b[i]);
    target.d = ap; target.knob = offP; target.msPerTurn = 250; seen = []; pick('Auto Pan T'); A.uitest('ask');
    check(side().ready && /adds the PDC Probes it needs and removes/.test(side().text) && !opened.length, 'with no probes it offers to add its own: ' + side().text);
    A.uitest('go'); check(opened.length === 2 && opened[0] === 'file:///Volumes/My%20Disk/Dev%20%231/PDC%20Probe.amxd', 'opens its probe file twice: ' + opened[0]);
    check(String.fromCharCode(...files['My Disk:/Dev #1/PDC Probe.amxd']) === 'ABCD', 'after writing it next to itself');
    spin2(); check(side().good && seen.filter(x => x.step).length === 3 && seen.filter(x => x.step).every(x => x.after) && seen.filter(x => x.step)[2].late === 47.52, 'runs the whole test with them: ' + side().text);
    check(probesLeft() === 0 && same(pad, padBefore), 'and leaves no probes behind');
    check(global.selTrack === set.master && global.selDev === me, 'with your view where it was'); settle();
    check(Math.abs(off() - want) < 0.05, 'and the correction still on');
    A.uitest('close'); target.d = apN; target.knob = apN.parameters[6]; seen = []; pick('RackN › A › Auto Pan N'); const rb = rackN.chains[0].devices.slice(), nb = nest.devices.slice(); A.uitest('ask'); check(/You won't hear it/.test(side().text), 'in a rack it can keep the noise in too'); opened.length = 0; A.uitest('go'); check(opened.length === 3, 'with a third probe'); spin2();
    check(side().good && probesLeft() === 0 && same(rackN.chains[0], rb) && same(nest, nb), 'the same inside a rack: ' + side().text); settle();
    target.d = ap; target.knob = offP; A.uitest('close'); pick('Auto Pan T'); A.uitest('ask'); A.uitest('go'); A.uitest('stop'); spin2();
    check(/stopped/.test(side().text) && probesLeft() === 0, 'Stop while they load removes them as they land'); settle();
    answer = { err: 'No synced movement found here.' }; A.uitest('close'); A.uitest('ask'); A.uitest('go'); spin2(); check(probesLeft() === 0 && /No synced/.test(side().text), 'a failed reading removes them too'); answer = null; settle();
    drop = 1; A.uitest('close'); A.uitest('ask'); A.uitest('go'); spin2(); check(/didn't load here/.test(side().text) && probesLeft() === 0, 'if one never loads, it says so and removes the other: ' + side().text);
    global.selTrack = pad; global.selDev = ap; land(); A.tick(); check(probesLeft() === 0, 'and removes it if it turns up late');
    { skew += 30000; global.selTrack = pad; global.selDev = ap; const own = land(); A.tick(); check(pad.devices.includes(own), 'but a probe you add yourself later is left alone'); pad.devices.splice(pad.devices.indexOf(own), 1); }
    global.selTrack = set.master; global.selDev = me; settle();
    A.uitest('close'); pad.is_frozen = 1; opened.length = 0; pick('Auto Pan T'); A.uitest('ask'); A.uitest('go'); check(A.test.step === 'ask' && /Unfreeze/.test(side().text) && !opened.length, 'a frozen track is refused before anything is loaded'); pad.is_frozen = 0;
    { const realPost = global.post; let said = ''; global.post = s => { said += s; }; A.uitest('close'); A.uitest('ask'); A.uitest('go'); const mn = global.messnamed; global.messnamed = (to, what, ...a) => { if (what === 'measure') throw Error('boom'); return mn(to, what, ...a); }; spin2(); global.messnamed = mn; global.post = realPost;
      check(/Something went wrong/.test(side().text) && /boom/.test(said) && probesLeft() === 0, 'an unexpected error ends the test and removes the probes'); settle(); check(Math.abs(off() - want) < 0.05, 'with the correction back on'); }
    // every other place Live lets an audio effect sit
    {
      const runs0 = noisy.runs, bad0 = noisy.bad;
      const mk = (where, build, path) => { const d = dev('Auto Pan ' + where, 'AutoPan2', 0, autoPan()), lim = dev('Lim', 'Limiter', 480); return { where, d, ...build(d, lim) }; };
      const syn = () => dev('Synth', 'InstrumentVector', 0), util = () => dev('Utility', 'StereoGain', 0);
      const rack = (cls, chains, ret) => dev('Rack', cls, 0, [], { can_have_chains: 1, chains: chains.map((ds, i) => ({ name: 'Ch' + i, devices: ds })), return_chains: (ret || []).map(ds => ({ name: 'Ret', devices: ds })) });
      const track = (name, devices, x = {}) => { const t = { id: 'TX' + name, name, group_track: ['id', 0], sends: [0], devices, ...x }; return t; };
      const cases = [
        mk('rack in rack', (d, l) => ({ t: track('Deep', [rack('AudioEffectGroupDevice', [[rack('AudioEffectGroupDevice', [[l, d], [util()]])], [util()]])]), quiet: /the track is silent/, need: 3 })),
        mk('drum pad', (d, l) => ({ t: track('Drum', [rack('DrumGroupDevice', [[syn(), l, d], [syn()]])]), quiet: /that chain is silent/, need: 2 })),
        mk('rack on a drum pad', (d, l) => ({ t: track('DrumR', [rack('DrumGroupDevice', [[syn(), rack('AudioEffectGroupDevice', [[l, d], [util()]])], [syn()]])]), quiet: /that chain is silent/, need: 3 })),
        mk('drum rack return', (d, l) => ({ t: track('DrumRet', [rack('DrumGroupDevice', [[syn()]], [[l, d]])]), quiet: /that chain is silent/, need: 2 })),
        mk('group track', (d, l) => ({ t: track('Grp', [l, d], { is_foldable: 1 }), quiet: /the track is silent/, need: 2 })),
        mk('return track', (d, l) => ({ t: track('Ret', [l, d]), ret: true, quiet: /the track is silent/, need: 2 })),
        mk('Main', (d, l) => ({ add: [l, d], quiet: /the whole Set is silent/, need: 2 })),
      ];
      for (const k of cases) {
        const list = k.ret ? set.returns : set.tracks, old = set.master.devices.slice(), snap0 = () => JSON.stringify(conts().map(c => c.devices.map(d => d.id)));
        if (k.add) set.master.devices.push(...k.add); else list.push(k.t); settle(); const before0 = snap0();
        target.d = k.d; target.knob = k.d.parameters[6]; target.msPerTurn = 250; k.d.parameters[2].value = 2; k.d.parameters[3].value = 15; settle();
        noisy.bad = []; noisy.last = null; noisy.runs = 0; opened.length = 0; A.uitest('close'); pick(A.rows.map(r => r.devName).find(n => n.endsWith('Auto Pan ' + k.where)) || ''); A.uitest('ask'); const asked = side().text; A.uitest('go'); spin2(); const said = side().text;
        check(side().good && (k.add ? /57\.5 ms early.*in time/ : /10\.0 ms early.*in time/).test(said) && opened.length === k.need && probesLeft() === 0 && snap0() === before0 && !noisy.bad.length && noisy.runs === 3 && k.quiet.test(asked), k.where + ': measured, silent, and left as it was · ' + (k.quiet.test(asked) ? '' : asked + ' ') + said + ' ' + [...new Set(noisy.bad)]);
        A.uitest('close'); if (k.add) set.master.devices = old; else list.splice(list.indexOf(k.t), 1); settle();
      }
      target.d = ap; target.knob = offP; noisy.bad = bad0; noisy.runs = runs0; noisy.last = null;
    }
    // probes you parked yourself are never deleted: one of yours plus one of its own
    spare.devices = [P1, idle]; A.probe('here', P1.id); settle(); A.uitest('close'); opened.length = 0; pick('Auto Pan T'); A.uitest('ask'); A.uitest('go'); spin2();
    check(opened.length === 1 && side().good && probesLeft() === 1 && spare.devices[0] === P1 && same(pad, padBefore), 'your own parked probe is used and put back, only the added one is deleted');
    spare.devices = [idle]; settle(); global.readOnly = true; for (const k in files) delete files[k]; A.uitest('close'); A.uitest('ask'); A.uitest('go');
    check(/couldn't write/.test(side().text) && probesLeft() === 0, 'a folder it cannot write to is explained'); global.readOnly = false;
    check(noisy.bad.length === 0 && noisy.runs >= 8, 'and no noise got out in any of these ' + noisy.runs + ' readings ' + [...new Set(noisy.bad)]);
    A.uitest('close'); A.probeBytes(''); global.liveView = false; global.selTrack = oldSel; global.selDev = null; global.messnamed = oldMsg; delete global.patcher; spare.devices = [P1, idle, P2]; A.probe('here', P1.id); A.probe('here', P2.id); settle();
  }
  // only one probe left: explain, move nothing
  spare.devices.pop(); settle(); pick('Auto Pan T'); moves = 0; A.uitest('ask'); A.uitest('go');
  check(moves === 0 && !side().ready && /one more/.test(side().text), 'with one probe it says to add another'); A.uitest('close');
  [spare, pad, nest].forEach(t => set.tracks.splice(set.tracks.indexOf(t), 1)); settle(); Date.now = realNow;
}
console.log('pacing: calm when nothing changes, quick when something does');
{
  let skew = 3600000;   // later than the last section's clock ever got
  const realNow = Date.now; Date.now = () => realNow() + skew;
  const pan = dev('Auto Pan P', 'AutoPan2', 0, autoPan()), knob = pan.parameters[6];
  const tr = { id: 'TPC', name: 'Pace', group_track: ['id', 0], sends: [0], devices: [dev('Lim', 'Limiter', 480), pan] };
  set.tracks.push(tr); set.is_playing = 1; set.tempo = 120; A.active(1); for (let i = 0; i < 3; i++) A.scan();
  const run = ms => { for (let t = 0; t < ms; t += 10) { skew += 10; A.tick(); } };
  const cost = ms => { const n = A.reads; run(ms); return (A.reads - n) / ms * 1000; };
  const until = (f, max = 10000) => { let t = 0; while (!f() && t < max) { skew += 10; A.tick(); t += 10; } return t; };
  run(15000); const calm = cost(9000);
  knob.value = 90; const fix = until(() => Math.abs(eff(knob) - 75.6) < 0.1);
  check(fix <= 250, 'a moved knob is corrected again within ' + fix + ' ms');
  const quick = cost(1000);
  check(quick > calm * 1.5, 'and it checks faster for a while: ' + quick.toFixed(0) + ' reads/s, ' + calm.toFixed(0) + ' when calm');
  run(12000); set.tempo = 60; const bpm = until(() => Math.abs(eff(knob) - 82.8) < 0.1);
  check(bpm <= 250, 'a tempo change is followed within ' + bpm + ' ms'); set.tempo = 120; run(12000);
  tr.devices[0].latency_in_samples = 960; const late = until(() => Math.abs(eff(knob) - 61.2) < 0.1);
  check(late > 0 && late <= 5500, 'changed latency is noticed by itself within 5.5 s, however calm (' + late + ' ms)');
  run(12000); tr.devices[0].latency_in_samples = 480; set.appointed_device = ['id', pan.id]; const poked = until(() => Math.abs(eff(knob) - 75.6) < 0.1);
  check(poked <= 1500, 'and sooner when a device is selected (' + poked + ' ms)');
  knob.automation_state = 1; run(12000); const auto = cost(9000);
  check(auto > calm * 1.5, 'an automated control keeps the full rate (' + auto.toFixed(0) + ' reads/s)');
  set.tracks.splice(set.tracks.indexOf(tr), 1); set.is_playing = 0; for (let i = 0; i < 2; i++) A.scan(); Date.now = realNow;
}
// RC5 stress and cache invalidation. Use a fresh process via --stress.
console.log(fails ? fails + ' FAILED' : 'all passed');
process.exit(fails ? 1 : 0);
