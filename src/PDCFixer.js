// PDC Helper — finds tempo-synced devices that run early because of plug-in
// latency upstream of them, and keeps them in time by offsetting a phase /
// offset / delay parameter. Runs in a v8.codebox in a Max for Live audio
// effect (Max 9 / Live 12+). The panel is drawn by PDCView.js (v8ui).
//
// Corrections are applied as parameter *modulation* (live.modulate~), not by
// moving knobs: the knob keeps the user's value, automation still works, and
// when PDC Helper is turned off or deleted the correction simply disappears.
//
// 1. Every 1.5 s (up to 4.5 s while nothing changes) it walks the Set (tracks, racks, groups, returns, Main) and
//    works out how much latency sits upstream of every device: that is how
//    early its tempo-synced LFO / sequencer runs against the audio.
// 2. Auto-link: devices it knows (Auto Pan, Auto Filter, Shifter) are linked
//    to their LFO Offset automatically, with the cycle length read from the
//    device's own rate. Unknown plug-ins get a best-guess suggestion that the
//    user accepts with one click (a wrong guess would change the sound).
// 3. Linked parameters follow latency, tempo and rate changes. Parameters
//    mapped to a macro are left alone. Only one PDC Helper per Set is active.
//
// Inlet: bang/init, active, sr, restore, uiselect, uiaccept, uiauto, uishow,
//        uifilter, uisort, uihelp, compare, cmd (link|unlink|rescan|show),
//        selparam, setmode, setcycle
// Outlets: 0 view (v8ui), 1 parameter menu, 2 storage (pattr),
//          3 mode menu, 4 cycle menu, 5 thispatcher (show/hide the menus),
//          6 modulation slots: "<slot> id <n>" / "<slot> val <-1..1>"

inlets = 1;
outlets = 8;

const OUT_VIEW = 0, OUT_PMENU = 1, OUT_STORE = 2, OUT_MODE = 3, OUT_CYCLE = 4, OUT_PATCHER = 5, OUT_MOD = 6;
const MOD_SLOTS = 32;
const SCAN_INTERVAL_MS = 1500;   // pause between sweeps
const TICK_MS = 10;              // the timer's tick
const SLICE_EVERY_MS = 25;       // one slice per 25 ms once a list is showing
const FIRST_SLICE_EVERY_MS = 15; // a little more often during the first read
const SLICE_MS = 3;              // how long one slice may read the Set
const MODES = [
  { label: "Delay ms +", unit: "ms", sign: 1 },
  { label: "Delay ms −", unit: "ms", sign: -1 },
  { label: "Phase ° +", unit: "deg", sign: 1 },
  { label: "Phase ° −", unit: "deg", sign: -1 },
  { label: "Phase % +", unit: "pct", sign: 1 },
  { label: "Phase % −", unit: "pct", sign: -1 },
];
// cycle menu: index 0 = read from the device, then fixed lengths in beats
const CYCLES = [0.25, 0.5, 1, 2, 4, 8, 16, 1/6,1/3,2/3,4/3,0.375,0.75,1.5,3,0.125,0.0625];
const CYCLE_LABELS = ["1/16", "1/8", "1/4", "1/2", "1 bar", "2 bars", "4 bars","1/16T", "1/8T", "1/4T", "1/2T", "1/16 D", "1/8 D", "1/4 D", "1/2 D", "1/32", "1/64"];
const CYCLE_AUTO = -1;

let L = null;
let initialized = false;
let isActive = true;
let sampleRate = 0;
let tempo = 120;
let barBeats = 4;
let selfId = "",songId="";
// views: the first four keep their numbers so filters saved in older Sets still work
const F_SYNCED = 0, F_EARLY = 1, F_ALL = 2, F_SOURCES = 3, F_ATTN = 4, F_FIXED = 5, F_TRACK = 6, F_LAST = 6;
let filterMode = 0;
let sortMode = 0;           // 0 Set order, 1 most early first
let helpPage = 0;           // 0 closed, 1..HELP.length a help page in the side panel
let counts = {};            // view -> number of rows it would show
let stOf = {};              // device path -> row status of the last sweep
let prevEarly = null, prevAttn = null;   // ids from the last sweep, for "now early" notices
let newAt = {};             // device id -> when it started needing attention
let notice = null;          // { text, good, until }
const NOTICE_MS = 8000, NEW_MS = 10000;
let comparing = null;       // { l, temp } while Compare is held
let compareSince = 0;
let selTrackId = "", lastTrackPoll = 0;
let rescanAsked = false;    // ↻ was pressed: confirm when the new read is done
let autoOn = true;
let ignore = [], ignoredIds={}, preset=null, choice=null, menuIds=[], draft={}, lastFast=0, cursor=0, peers={}, lastPing=0;            // devices the user unlinked: auto-link leaves them alone
let rows = [];
let allCands = [];
let selected = null;        // { path, devName, trackName }
let selParam = -1;
let selMode = 3;
let selCycle = CYCLE_AUTO;
let links = [];
let lastSaved = "";
let lastView = "";
let pendingRestore = null;
let scanTask = null;
let scanMs = 0, scanPeak = 0, scanSlices = 0;   // reading time of the last sweep (all slices), decaying peak, slice count
let scanning = false;
let flash = "";             // one-off message for the side panel
let profiles = {};          // device id -> { n, prof }
let menusShown = null;
let slots = [];             // slot -> { owner, pid, val } (what each live.modulate~ is doing)
let otherFixer = "";        // another active PDC Helper, if any
let allOrder = [];

// ---------------------------------------------------------------- messages

function bang() { init(); }

function init() {
  if (initialized) return;
  L = new LiveAPI("live_set");
  if (!L || Number(L.id) === 0) return;
  songId=String(L.id);thisDev=thisDev||new LiveAPI("this_device");selfId = String(thisDev.id);
  initialized = true;
  if (pendingRestore !== null) { restore(pendingRestore); pendingRestore = null; }
  scanTask = new Task(tick, this);
  scanTask.interval = TICK_MS;
  scanTask.repeat();
  rescanSoon();
  render();
  probeCmd("hello");
}

function active(v) {
  const on = Number(v) !== 0;
  if (on === isActive) return;
  isActive = on; rescanSoon();
  if (!initialized) return;
  outlet(7,["peer",Number(selfId),isActive?1:0]); if (!isActive) {endCompare();restoreAllLinks();}
  refresh();
}

function sr(v) { const s = Number(v); if (s > 1000 && s!==sampleRate) {sampleRate=s;if(initialized)rescanSoon();} }

function restore(s) {
  s = String(s);
  if (s === lastSaved) return;
  if (!initialized) { pendingRestore = s; return; }
  try {
    const d = JSON.parse(decodeURIComponent(s));
    endCompare();
    restoreAllLinks();          // release the current links' modulation before replacing them
    if (Array.isArray(d)) { links = d; }                 // version 1: just the links
    else if (d && typeof d === "object") {
      links = Array.isArray(d.links) ? d.links : [];
      autoOn = d.auto !== 0 && d.auto !== false;
      ignore = Array.isArray(d.ignore) ? d.ignore : []; ignoredIds={}; preset=d.preset||null;
      filterMode = clampInt(d.filter || 0, 0, F_LAST);
      sortMode = d.sort ? 1 : 0;
    }
    links.forEach(l => { if (l.cycle === undefined) l.cycle = 4; if (!l.origin) l.origin = "manual"; });
    lastSaved = s;
  } catch (e) { post("PDC Helper: could not restore links\n"); }
  refresh();
}

function uiselect(i) { if (testBusy()) return; test = null;
  guard("select", () => {
    i = Number(i);
    if (i < 0 || !rows[i]) { endCompare(); selected = null; flash = ""; refresh(); lastView = ""; render(); return; }
    selectRow(i);
  });
}
// double-click a row: select it and show it in Live
function uishow(i) { if (testBusy()) return; test = null; guard("show", () => { if (rows[Number(i)]) { selectRow(Number(i)); doShow(); } }); }
function uiaccept(i) { if (testBusy()) return; test = null;
  guard("accept", () => {
    selectRow(Number(i));
    const c = rows[Number(i)];
    if (c && c.suggest && !representative(c.path)) {
      selParam = c.suggest.phaseIdx; selMode = modeFor(c.suggest); selCycle = c.suggest.rate ? CYCLE_AUTO : 4;
      doLink("accepted");
    }
  });
}
function uiauto() { if (testBusy()) return; test = null;
  guard("auto", () => {
    autoOn = !autoOn;
    if (!autoOn) {
      links.filter(l => l.origin === "auto").forEach(l => restoreLink(l));
      links = links.filter(l => l.origin !== "auto");
      flash = "Auto-link off. Automatic corrections removed.";
    } else { flash = "Auto-link on."; ignore = []; ignoredIds={}; }
    saveLinks(); refresh();
  });
}
function uifilter(i) { if (testBusy()) return; test = null;
  endCompare();
  filterMode = arguments.length ? clampInt(i, 0, F_LAST) : (filterMode + 1) % 4;
  flash = ""; helpPage = 0;
  if (filterMode === F_TRACK) pollTrack(true);
  // keep the selected device (and its buttons) if it's in the new view too
  if (selected) {
    const c = allCands.find(x => x.path === selected.path);
    if (!c || filterMode === F_SOURCES || !inView(c, filterMode)) selected = null;
  }
  saveLinks(true); refresh();
}
function uisort() { if (testBusy()) return; test = null; sortMode = sortMode ? 0 : 1; saveLinks(true); refresh(); }
// help pages in the side panel: uihelp toggles, uihelp n opens page n (0 closes)
function uihelp(n) { if (testBusy()) return; test = null;
  endCompare();
  helpPage = arguments.length ? clampInt(n, 0, HELP.length) : (helpPage ? 0 : 1);
  if (helpPage) selected = null;
  lastView = ""; render();
}

// Compare (hold): on a linked device, take its correction off while held; on a device
// that isn't linked yet, try the chosen knob while held. Let go to go back.
function compare(on) { if (testBusy()) return; test = null;
  guard("compare", () => {
    if (Number(on)) {
      endCompare();
      if (!selected || !isActive || otherFixer) return;
      const c = allCands.find(x => x.path === selected.path);
      if (!c) return;
      let l = linkFor(c.path), temp = false;
      if (!l) {
        if (selParam < 0) { flash = "Choose a parameter first."; lastView = ""; render(); return; }
        l = trialLink(c);
        if (!l) return;
        temp = true;
        applyLink(l);
      } else slotFree(l);
      comparing = { l, temp };
      compareSince = Date.now();
    } else endCompare();
    lastView = ""; render();
  });
}
// a link to the chosen knob that isn't saved: for Hold: try and Test this
function trialLink(c) {
  if (blockedReason(c.path + " parameters " + selParam)) return null;
  const prof = c.prof;
  const rate = draft.rate || (selCycle === CYCLE_AUTO && prof && prof.rate && prof.phaseIdx === selParam) ? prof.rate : null;
  const l = { path: c.path, paramIdx: selParam, mode: selMode, cycle: (selCycle === CYCLE_AUTO && !rate) ? 4 : selCycle, rate,
              cand: c, correctionMs: c.upstream / (snap ? snap.SR : 48000) * 1000, lastDelta: 0 };
  Object.assign(l, draft);
  return validMenu(c, selParam) && capture(l, c) ? l : null;
}
function endCompare() {
  if (!comparing) return;
  const { l, temp } = comparing;
  comparing = null;
  if (temp) slotFree(l);
  else if (links.indexOf(l) >= 0 && !l.missing && isActive && !otherFixer && l.cand && l.cand.isOn) applyLink(l);
}

// the track selected in Live, for the "This track" view
// (followed all the time, so the view is ready when you switch to it; one kept LiveAPI object, read every 300 ms)
let trackApi = null;
function pollTrack(force) {
  if (!force && Date.now() - lastTrackPoll < 300) return;
  lastTrackPoll = Date.now();
  if (snap) pollDevice();
  let id = "";
  try {
    if (!trackApi) trackApi = new LiveAPI("live_set view selected_track");
    else trackApi.path = "live_set view selected_track";
    id = String(trackApi.id);
  } catch (e) {}
  // Selecting PDC Helper's own track to look at it mustn't change the view: keep the last other track
  if (!snap) return;                                   // not until we know which track we're on
  const me = allOrder.find(c => c.id === selfId);
  if (me && selTrackId === me.trackId) selTrackId = "";
  if (!id || id === "0" || (me && id === me.trackId)) return;
  if (id !== selTrackId) { selTrackId = id; poke(); if (!force && filterMode === F_TRACK) refresh(); }
}

let entered=0, picking=false;
function amount(v){entered=Number(v);}
function action(i){ if (testBusy()) return; test = null;
 guard("options",()=>{
  const c=selected&&allCands.find(o=>o.id===selected.id);
  if(!c||!validDevice(c))return;
  endCompare();
  const l=linkFor(c.path), a=l||draft;
  flash="";
  picking=false;
  switch(Number(i)){
   case 0:return;
   case 1:
    if(selParam<0){flash="Choose a target first.";break;}
    picking=true;flash="Choose the rate in the parameter menu.";break;
   case 2:case 3:case 4:
    if(!(entered>0&&Number.isFinite(entered))){flash="Enter a positive number beside Options.";break;}
    if(i==4)a.period=entered;
    else{a.customMs=i==3?entered:0;a.customBeats=i==2?entered:0;}
    flash="Set "+entered+[" beats"," ms"," per cycle"][i-2];break;
   case 5:
    if(!l){flash="Select a linked knob to save.";break;}
    preset={fp:l.fp,paramIdx:l.paramIdx,paramName:l.paramName,rate:l.rate,mode:l.mode,cycle:l.cycle,period:l.period,customBeats:l.customBeats,customMs:l.customMs};
    flash="Profile saved in this Set.";break;
   case 6:{
    if(!preset){flash="Save a profile first.";break;}
    const copy={...preset,path:c.path,trackName:c.trackName,devName:c.devName,origin:"manual"};
    const f=identity(copy,c);
    if(!f||f.fp!==preset.fp||!validMenu(c,copy.paramIdx)){flash="Profile mismatch. Check parameters.";break;}
    if(links.some(x=>x.path===c.path&&x.paramIdx===copy.paramIdx)){flash="Already linked.";break;}
    if(capture(copy,c)){links.push(copy);syncMenus(copy);delete ignoredIds[c.id];ignore=ignore.filter(k=>k!==keyOf(c));flash="Profile applied. Verify by ear.";}
    break;
   }
   case 7:
    for(const x of links.filter(x=>x.path===c.path))restoreLink(x);
    links=links.filter(x=>x.path!==c.path);
    ignoredIds[c.id]=true;ignore=allCands.filter(x=>ignoredIds[x.id]).map(keyOf);
    draft={};flash="Ignored. All links on this device removed.";break;
   case 8:
    delete ignoredIds[c.id];ignore=ignore.filter(k=>k!==keyOf(c));flash="Enabled.";break;
   case 9:
    a.period=a.customBeats=a.customMs=0;flash="Custom timing cleared.";break;
   case 10:{
    const group=links.filter(x=>x.path===c.path);
    if(group.length)syncMenus(group[(group.indexOf(l)+1)%group.length]);
    else flash="No linked knobs.";
    break;
   }
   case 12:{
    const issues=links.filter(x=>x.missing||x.note&&x.note!=="free"&&x.note!=="off").length;
    const uncertain=new Set(allCands.filter(x=>x.routeIssue).map(x=>x.trackId)).size;
    const n=slots.filter(x=>x&&x.owner).length;
    flash=(!isActive||otherFixer||scanErr||snapBad||comparing?"Paused or incomplete · ":"Last scan · ")+n+"/32 active · "+issues+" link issues · "+uncertain+" uncertain tracks. Verify audio.";
    break;
   }
   case 11:flash="Estimated path · "+fmtMs(c.upstream/(sampleRate||48000)*1000)+" · "+(aheadNames(c)||"no sources");break;
  }
  if(l && [2,3,4,9].includes(Number(i)))l.origin="manual";
  saveLinks();refresh();
 });
}
function chooseRate(i){
 picking=false;
 const c=selected&&allCands.find(x=>x.id===selected.id);
 outlet(OUT_PMENU,["set",Math.max(0,selParam)]);
 if(!c || !validMenu(c,i)||!validMenu(c,selParam)||i===selParam){flash="Choose a different rate control.";render();return;}
 const rate={type:"param",idx:i};
 if(!(rateBeats(c.path,rate)>0)){flash="Rate must display a division or bars.";render();return;}
 const l=linkFor(c.path),a=l||draft;
 if(l){
  const old=identity(l,c);
  if(!old||old.fp!==l.fp||old.ids!==l.runtime&&l.runtime){flash="Controls changed. Unlink first.";render();return;}
  const trial={...l,rate};
  if(!capture(trial,c))return;
  l.fp=trial.fp;l.runtime=trial.runtime;l.origin="manual";
 }
 a.rate=rate;a.customMs=a.customBeats=0;selCycle=-1;
 if(l)l.cycle=-1;
 outlet(OUT_CYCLE,["set",0]);flash="Rate · "+menuIds[i][1];saveLinks();refresh();
}

function selparam(i) { if (testBusy()) return; test = null;
  if(picking){chooseRate(Number(i));return;}
  selParam=Number(i); flash=""; draft={};
  choice=selected && links.find(l=>l.path===selected.path && l.paramIdx===selParam);
  if(choice) syncMenus(choice);
  else if(selected) {selCycle=4;outlet(OUT_CYCLE,["set",5]);}
  render();
}
function syncMenus(l){
  choice=l;selParam=l.paramIdx;selMode=l.mode;selCycle=l.cycle;
  outlet(OUT_PMENU,["set",selParam]);outlet(OUT_MODE,["set",selMode]);outlet(OUT_CYCLE,["set",selCycle+1]);
}
function setmode(i) { if (testBusy()) return; test = null;
  selMode = clampInt(i, 0, MODES.length - 1);
  const l = selected && linkFor(selected.path);
  if (l && l.mode !== selMode) { l.mode = selMode; if (l.origin === "auto") l.origin = "manual"; saveLinks(); refresh(); }
}
function setcycle(i) { if (testBusy()) return; test = null;
  const n = clampInt(i, 0, CYCLES.length);
  draft.customMs=draft.customBeats=0; selCycle = n === 0 ? CYCLE_AUTO : n - 1;
  const l = selected && linkFor(selected.path);
  if (l) { l.customMs=l.customBeats=0; l.cycle = selCycle; if (l.origin === "auto") l.origin = "manual"; saveLinks(); refresh(); }
}

function cmd(name) { if (testBusy()) return; test = null;
  name = String(name);
  guard(name, () => {
    if (name === "link") {
      // "Link it" on a possible fix: remember it was a suggestion, so the panel keeps saying so
      const c = selected && allCands.find(x => x.path === selected.path);
      doLink(c && c.suggest && selParam === c.suggest.phaseIdx ? "accepted" : "manual");
    }
    else if (name === "unlink") doUnlink();
    else if (name === "rescan") { rescanAsked = true; notice = { text: "Rescanning…", good: true, until: Date.now() + 120000 }; prevEarly = null; profiles = {}; profileKinds = {}; Object.keys(syncInfo).forEach(dropInfo); kindInfo = {}; devCache = {}; lastView = ""; flash = ""; rescanSoon(); render(); }
    else if (name === "show") doShow();
  });
}

function notifydeleted() {
  try { if (initialized) {outlet(7,["peer",Number(selfId),0]);isActive=false;if(testBusy())quiet();endCompare();restoreAllLinks();} } catch (e) {}
  if (scanTask) scanTask.cancel();
}

function anything() { flash = "Unknown message: " + messagename; lastView = ""; render(); }

// ---------------------------------------------------------------- selection & linking

function selectRow(i) {
  const c = rows[i];
  if (!c) return;
  poke();
  if (!(selected && selected.path === c.path)) endCompare();
  flash = ""; helpPage = 0;
  picking=false;choice=null; draft={}; menuIds=[]; selected = { id:c.id, path: c.path, devName: c.devName, trackName: c.trackName };
  outlet(OUT_PMENU, "clear");
  const n = safeCount(c.path, "parameters");
  for (let k = 0; k < n; k++) {
    L.path = c.path + " parameters " + k;
    menuIds.push([Number(L.id),str((apiCalls++,L.get("name")))]); outlet(OUT_PMENU, ["append", str((apiCalls++,L.get("name")))]);
  }
  if (n === 0) outlet(OUT_PMENU, ["append", "(no parameters exposed)"]);
  const l = representative(c.path);
  const prof = c.prof;
  if (l) { choice=l; selParam = l.paramIdx; selMode = l.mode; selCycle = l.cycle; }
  else if (prof && prof.phaseIdx >= 0) { selParam = prof.phaseIdx; selMode = modeFor(prof); selCycle = prof.rate ? CYCLE_AUTO : 4; }
  else { selParam = -1; selMode = 3; selCycle = 4; }
  outlet(OUT_PMENU, ["set", Math.max(selParam, 0)]);
  outlet(OUT_MODE, ["set", selMode]);
  outlet(OUT_CYCLE, ["set", selCycle === CYCLE_AUTO ? 0 : selCycle + 1]);
  lastView = "";
  render();
}

const lomId = v => (isNaN(Number(v)) ? v : Number(v));

// select the device in Live and bring up its track's device view
function doShow() {
  if (!selected) return;
  const c = allOrder.find(x => x.path === selected.path);
  if (!c) { flash = "This device is gone."; lastView = ""; render(); return; }
  const tpath = c.path.replace(/ devices \d+.*$/, "");
  try {
    L.path = tpath;
    const tid = L.id;
    L.path = "live_set view";
    if (/^live_set (tracks|return_tracks) \d+$|^live_set master_track$/.test(tpath)) L.set("selected_track", "id", lomId(tid));
    L.call("select_device", "id", lomId(c.id));
    L.path = "live_app view";
    (apiCalls++,L.call("show_view", "Detail"));
    (apiCalls++,L.call("show_view", "Detail/DeviceChain"));
  } catch (e) { flash = "Couldn't show it: " + e; lastView = ""; render(); }
}

function doLink(origin) {
  endCompare();
  if (!initialized || !selected) { flash = "Click a device in the list first."; lastView = ""; render(); return; }
  if (selParam < 0) { flash = "Choose the parameter that shifts its timing (phase, offset or delay)."; lastView = ""; render(); return; }
  const ppath = selected.path + " parameters " + selParam;
  L.path = ppath;
  if (Number(L.id) === 0) { flash = "That parameter no longer exists."; lastView = ""; render(); return; }
  const block = blockedReason(ppath);
  if (block) { flash = "Can't link: that parameter is " + block + "."; lastView = ""; render(); return; }
  const old = linkFor(selected.path); if(!validMenu(selected,selParam)){flash="Select the row again. Controls changed.";render();return;}
  if(old) return;
  L.path = ppath;
  const base = displayOf(ppath, num((apiCalls++,L.get("value"))));
  if (isNaN(base)) { flash = "That parameter doesn't show a number. Pick a phase, offset or delay parameter."; lastView = ""; render(); return; }
  const c = allCands.find(x => x.path === selected.path);
  const prof = c && c.prof;
  const rate = draft.rate || (selCycle === CYCLE_AUTO && prof && prof.rate && prof.phaseIdx === selParam) ? prof.rate : null;
  L.path = ppath;
  const added={
    path: selected.path, devName: selected.devName, trackName: selected.trackName,
    paramIdx: selParam, paramName: str((apiCalls++,L.get("name"))),
    mode: selMode, cycle: (selCycle === CYCLE_AUTO && !rate) ? 4 : selCycle, rate,
    lastDelta: 0, origin, did:selected.id,
  };
  Object.assign(added,draft);
  if(!capture(added,c)){flash="Check the device and rate. Reselect row.";render();return;}
  links.push(added);choice=added;draft={}; delete ignoredIds[selected.id];
  ignore = ignore.filter(k => k !== keyOf(selected));
  flash = "";
  saveLinks();
  lastView = "";
  refresh();
}

function doUnlink() {
  if (!selected) return;
  endCompare();
  const l = linkFor(selected.path);
  if (!l) return;
  restoreLink(l);
  links = links.filter(x => x !== l);
  if(!representative(selected.path))ignoredIds[selected.id]=true; ignore=allCands.filter(c=>ignoredIds[c.id]).map(keyOf); choice=null;
  flash = "Unlinked. Correction removed" + (autoOn ? "; auto-link will leave this device alone." : ".");
  saveLinks();
  lastView = "";
  refresh();
}

function keyOf(o) { return JSON.stringify([o.path,o.trackName,o.devName]); }
function modeFor(prof) {
  if (prof.unit === "ms") return 0;
  if (prof.unit === "pct") return prof.sign > 0 ? 4 : 5;
  return prof.sign > 0 ? 2 : 3;
}

// ---------------------------------------------------------------- scanning

// ---------------------------------------------------------------- scanning
// Reading the Set goes through Live's interface thread, so a big Set read in one go
// would freeze Live's screen. A sweep is therefore read in slices of SLICE_MS,
// one slice every TICK_MS; the list and the corrections update when a sweep completes.
let sweep = null, sweepWork = 0, sweepSlices = 0, sweepLongest = 0, nextSweepAt = 0;
let sliceLongest = 0;
let firstDone = false;
let slowStep = { ms: 0, where: "" };
const DIAG_STEPS = false;      // test builds only: slowest step + a log file
let scanErr = "", progress = "", lastProgressDraw = 0;        // longest single slice of the last sweep (diagnostics)

let lastSliceAt = 0, lastLogAt = 0, sentRows = [];
let curOp = "";
function op(label, f) {                       // test builds: time one Live call
  if (!DIAG_STEPS) return f();
  const t = Date.now(); const r = f(); const dt = Date.now() - t;
  if (dt > 40) dlog("SLOW " + dt + " ms " + label);
  return r;
}
function dlog(msg) {
  if (!DIAG_STEPS) return;
  try {
    const f = new File("/private/tmp/pdcfixer-diag.txt", "write");
    if (f.isopen) { f.position = f.eof; f.writeline(new Date().toISOString() + " " + msg); f.close(); }
  } catch (e) {}
}
let apiCalls=0,scanStartCalls=0,scanReads=0,scanStartTime=0,scanWall=0,peakTick=0;
let routeKey="",routeCache=null,routeIssues=[],dirtyCount=0;
function tick() {
  const tickStart=Date.now();
  try { tickInner(); }
  catch (e) { dlog("tick error: " + e + " " + (e && e.stack)); post("PDC Helper tick error: " + e + "\n"); }
  peakTick=Math.max(peakTick,Date.now()-tickStart);
  if (Date.now() - lastLogAt > 1000) {
    lastLogAt = Date.now();
    dlog("progress=" + progress + " work=" + sweepWork + " slices=" + sweepSlices + " longest=" + sweepLongest + " snap=" + !!snap + " sweep=" + !!sweep + " slow=" + slowStep.ms + "@" + slowStep.where + " err=" + scanErr);
  }
}
function tickInner() {
  if (!initialized) return;
  testTick();
  if(!isActive)return;
  pollTrack(false); fastUpdate();
  // Compare is a hold: if the release never arrives, let go after 15 s
  if (comparing && !testBusy() && Date.now() - compareSince > 15000) { endCompare(); lastView = ""; render(); }
  if (notice && Date.now() > notice.until) { notice = null; lastView = ""; render(); }
  if (Date.now() - lastSliceAt < (snap ? SLICE_EVERY_MS : FIRST_SLICE_EVERY_MS)) return;
  lastSliceAt = Date.now();
  if (!sweep) {
    if (Date.now() < nextSweepAt) return;
    scanStartCalls=apiCalls; scanStartTime=Date.now(); sweep = backgroundScan(); sweepWork = 0; sweepSlices = 0; sweepLongest = 0;
  }
  const t0 = Date.now();
  let done = false;
  try {
    do {
      const s0 = Date.now(), where = progress;
      done = sweep.next().done;
      if (DIAG_STEPS && Date.now() - s0 > slowStep.ms) slowStep = { ms: Date.now() - s0, where: where + "→" + progress };
    } while (!done && Date.now() - t0 < SLICE_MS);
  } catch (e) {
    post("PDC Helper scan error: " + e + (e && e.stack ? "\n" + e.stack : "") + "\n");
    dlog("scan error at " + progress + ": " + e + " " + (e && e.stack));
    scanErr = String(e && e.message || e) + (e && e.lineNumber ? " (line " + e.lineNumber + ")" : "");
    finishing=false;snapBad=true;restoreAllLinks();sweep = null; nextSweepAt = Date.now() + SCAN_INTERVAL_MS;
    render();
    return;
  }
  const dt = Date.now() - t0;
  sweepWork += dt; sweepSlices++; sweepLongest = Math.max(sweepLongest, dt);
  // while the first list isn't there yet, show how far reading has got
  if (!snap && !done && Date.now() - lastProgressDraw > 400) {
    lastProgressDraw = Date.now();
    scanMs = sweepWork; scanSlices = sweepSlices; sliceLongest = sweepLongest;
    render();
  }
  if (done) {
    sweep = null; sweepsDone++;
    scanMs = sweepWork; sliceLongest = sweepLongest; scanSlices = sweepSlices;
    scanPeak = Math.max(scanPeak * 0.9, scanMs);
    // in a very big Set, pause longer between sweeps so reading never takes more than ~1/10 of the time
    // (the first sweep also reads every device's parameter names once, so it doesn't count)
    // and while sweeps keep finding the same thing, the pause grows to 4.5 s; poke() cuts it short
    const found = routeKey + allCands.map(c => c.id + (c.synced ? "s" : "") + (c.isOn ? "" : "o")).join();
    calm = found === lastFound && !dirtyCount ? calm + 1 : 0; lastFound = found;
    lastSweepEnd = Date.now(); lastWork = sweepWork;
    nextSweepAt = lastSweepEnd + (firstDone ? Math.max(SCAN_INTERVAL_MS * [1, 1, 2, 3][Math.min(calm, 3)], 9 * sweepWork) : SCAN_INTERVAL_MS);
    firstDone = true;
    scanErr = ""; progress = "";
    scanReads=apiCalls-scanStartCalls; scanWall=Date.now()-scanStartTime;
    render();
  }
}
let finishing=false;
function* backgroundScan(){
  yield* gather();
  finishing=true;
  try { yield* finishSteps(); } finally {finishing=false;}
}

let calm = 0, lastFound = "", lastSweepEnd = 0, lastWork = 0;
// something was selected, added or removed: don't sit out a long pause
function poke() { calm = 0; if (!sweep) nextSweepAt = Math.min(nextSweepAt, lastSweepEnd + Math.max(500, 4 * lastWork)); }
let appointed = "";
function pollDevice() {
  const a = str((apiCalls++, apiFor(songId).get("appointed_device")));
  if (a !== appointed) { appointed = a; poke(); }
}

// start a new sweep at the next tick (dropping one in progress)
function rescanSoon() { finishing=false; sweep = null; nextSweepAt = 0; }

// a complete sweep right now, in one go (first load of the test harness, ↻)
function scan() {
  if (!initialized) return;
  sweep = null;
  const t0 = Date.now();
  try { const g = gather(); while (!g.next().done) {} scanErr = ""; progress = ""; finish(); sweepsDone++; }
  catch (e) { post("PDC Helper scan error: " + e + "\n"); }
  scanMs = Date.now() - t0; sliceLongest = scanMs; scanSlices = 1;
  nextSweepAt = Date.now() + SCAN_INTERVAL_MS;
}

// rebuild the list and re-apply corrections from the last sweep, without reading the Set again
function refresh() { if (initialized && snap) finish(); }

let snap = null;              // the last completed sweep: { all, others, SR }

// One LiveAPI object per Live object, kept between sweeps. Reading through a kept object
// is one request to Live; finding an object by its path again costs two or three more.
let apis = {}, apiSeen = {};
function apiFor(id) {
  id = String(id);
  apiSeen[id] = 1;
  return apis[id] || (apis[id] = lapi(id));
}
// Never let a LiveAPI object be garbage-collected. Live keeps a collected object's path
// watchers, and each one left behind is called (and logs an error) on every track insert or
// delete: after a few bulk edits that stalled Live for tens of seconds, even with PDC Helper
// bypassed. Spare objects wait in a pool and are pointed at their next object with .id.
let thisDev = null, finder = null, apiNew = 0;
const freeApis = [], freeSet = new Set();
function lapi(id) {
  const a = freeApis.pop();
  if (!a) { apiNew++; return new LiveAPI("id " + id); }
  freeSet.delete(a);
  const n = Number(id); a.id = isNaN(n) ? id : n;
  return a;
}
function release(a) { if (a && a !== L && !freeSet.has(a)) { freeSet.add(a); freeApis.push(a); } }
// one kept object for finding things by path (setting .path again leaves nothing behind)
function find(path) { if (!finder) { apiNew++; finder = new LiveAPI("live_set"); } finder.path = path; return finder; }
// a list property ("devices", "chains", "tracks" ...) comes back as id 3 id 7 ...: one request for the whole list
function idsOf(api, prop) {
  const v = (apiCalls++,api.get(prop)), out = [];
  if (Array.isArray(v)) for (let i = 0; i + 1 < v.length; i += 2) if (String(v[i]) === "id" && String(v[i + 1]) !== "0") out.push(String(v[i + 1]));
  return out;
}
let sweepNo = 0;
const NAME_EVERY = 4;          // names are re-read every 4th sweep (they only change on rename)

function resolveRoutes(tracks,returns,master){
 const all=tracks.concat(returns,[master]), names=new Map(),byId=new Map();
 for(const t of all){
  t.edges=[];t.issue="";byId.set(t.id,t);
  if(t===master)continue;
  if(!names.has(t.name))names.set(t.name,[]);
  names.get(t.name).push(t);
 }
 function edge(src,dst,pre){
  if(!src||!dst)return;
  if(!dst.edges.some(e=>e.src===src&&e.pre===!!pre))dst.edges.push({src,pre:!!pre});
 }
 function lookup(name,dst){
  const matches=names.get(name)||[];
  if(matches.length>1){
   if(dst)dst.issue="duplicate route name";
   else matches.forEach(t=>t.issue="duplicate destination");
   return null;
  }
  return matches[0];
 }
 for(const t of tracks.concat(returns)){
  const out=t.outName||"", parent=byId.get(t.groupId);
  if(/^main$|^master$/i.test(out))edge(t,master);
  else if(parent && (/^group$/i.test(out)||out===parent.name))edge(t,parent);
  else if(/^(ext\.? out|external out|sends only|no output|no audio|no midi)/i.test(out)){}
  else if(names.has(out)){
   const dst=lookup(out);
   if(dst){
    if(dst!==parent && t.outChannel && !/track in|^in$/i.test(t.outChannel))dst.issue="check output tap";
    edge(t,dst);
   }
  }else if(!out){edge(t,parent||master);if(t.audioOut)(parent||master).issue="output unavailable";}
  else if(t.audioOut){(parent||master).issue="unknown output route";}
  if(t.inRouteName && !names.has(t.inRouteName) && !/^(ext\.? in|external in|no input|resampling|no audio)/i.test(t.inRouteName))t.issue="unknown input route";
  if(/^resampling$/i.test(t.inRouteName))t.issue="resampling input";
  if(t.inRouteName && names.has(t.inRouteName)){
   const src=lookup(t.inRouteName,t);
   if(src){
    if(t.inRouteChannel && !/pre fx|post fx|post mixer/i.test(t.inRouteChannel))t.issue="check input tap";
    edge(src,t,/pre fx/i.test(t.inRouteChannel));
   }
  }
  t.sends.forEach((on,j)=>{if(on)edge(t,returns[j]);});
 }
 // Longest upstream latency per track. In a send loop the edge that closes the loop is skipped
 // (Live doesn't compensate it, and adding it counts the loop's latency twice). A result that
 // skipped such an edge depends on where the walk started, so it isn't cached.
 const memo={},out={},stack=new Set();let budget=20000;
 function visit(t){
  if(memo[t.id])return {lat:memo[t.id],cyc:false};
  if(stack.has(t)){t.issue="routing feedback";return null;}
  stack.add(t);budget--;
  let lat=Z,cyc=false;
  for(const e of t.edges){
   const r=visit(e.src);
   if(e.src.issue)t.issue=t.issue||"uncertain upstream route";
   if(r===null){cyc=true;continue;}
   if(r.cyc)cyc=true;
   lat=lmax(lat,e.pre?r.lat:ladd(r.lat,e.src.chainLat));
  }
  stack.delete(t);
  if(!cyc||budget<0)memo[t.id]=lat;
  return {lat,cyc};
 }
 all.forEach(t=>{out[t.id]=visit(t).lat;});
 return out;
}

function* gather() {
  sweepNo++;
  apiSeen = {};
  const S = apiFor(songId);
  readTransport(S);
  tempo = num((apiCalls++,S.get("tempo"))) || 120;
  const sn = num((apiCalls++,S.get("signature_numerator"))) || 4, sd = num((apiCalls++,S.get("signature_denominator"))) || 4;
  barBeats = sn * 4 / sd;
  let srGuess = 0;
  const trackIds = idsOf(S, "tracks"), retIds = idsOf(S, "return_tracks"), mainId = idsOf(S, "master_track")[0];

  function* readTrack(id, path, kind) {
    const A = apiFor(id);
    const t = { path, kind, id: String(id), name: str((apiCalls++,A.get("name"))), groupId: "0",
                sends: [], inRouteName: "", inRouteChannel: "", outRouteName: "", outRouteChannel: "", candidates: [] };
    if(kind!=="master"){
      t.audioOut=!!num((apiCalls++,A.get("has_audio_output")));
      if(t.audioOut){
        t.outName=routingName((apiCalls++,A.get("output_routing_type")));
        t.outChannel=routingName((apiCalls++,A.get("output_routing_channel")));
      }else t.outName="No Audio";
      const mix = idsOf(A, "mixer_device")[0];
      if (mix) idsOf(apiFor(mix), "sends").forEach(sid => t.sends.push(num((apiCalls++,apiFor(sid).get("value"))) > 1e-4));
    }
    if (kind === "track") {
      const gt = (apiCalls++,A.get("group_track"));
      t.groupId = Array.isArray(gt) ? String(gt[gt.length - 1]) : "0";
      if(num((apiCalls++,A.get("has_audio_input"))) && !num((apiCalls++,A.get("is_foldable")))){
        t.inRouteName = routingName((apiCalls++,A.get("input_routing_type")));
        t.inRouteChannel = routingName((apiCalls++,A.get("input_routing_channel")));
      }
    }
    t.chainLat = yield* walkChain(A, path, Z, "", t.candidates, (s, ms) => { if (s > 0 && ms > 0 && !srGuess) srGuess = s / ms * 1000; });
    return t;
  }

  const tracks = [];
  for (let i = 0; i < trackIds.length; i++) { progress = "track " + (i + 1) + " of " + trackIds.length; yield; tracks.push(yield* readTrack(trackIds[i], "live_set tracks " + i, "track")); }
  const returns = [];
  for (let j = 0; j < retIds.length; j++) { progress = "return tracks"; yield; returns.push(yield* readTrack(retIds[j], "live_set return_tracks " + j, "return")); }
  progress = "Main";
  const master = yield* readTrack(mainId, "live_set master_track", "master");
  if (!sampleRate && srGuess) sampleRate = Math.round(srGuess);
  const SR = sampleRate || 48000;

  // Only solve the graph again if a routing input or latency source changed.
  const graph=tracks.concat(returns,[master]);
  const key=JSON.stringify(graph.map(t=>[t.kind,t.id,t.name,t.groupId,t.audioOut,t.outName,t.outChannel,t.inRouteName,t.inRouteChannel,t.sends,t.chainLat]));
  if(!routeCache || routeKey!==key || rescanAsked){
    routeCache=resolveRoutes(tracks,returns,master);
    routeKey=key;routeIssues=graph.map(t=>t.issue);
  }else graph.forEach((t,i)=>t.issue=routeIssues[i]);
  const memo=routeCache;
  yield;
  const all = [];
  tracks.concat(returns, [master]).forEach(t => {
    const base = memo[t.id] || Z;
    t.candidates.forEach(c => {
      const u = ladd(base, c.localUpstream);
      c.routeIssue=t.issue;c.upstream = u.n; c.src = u.src; c.trackName = t.name; c.trackId = t.id; all.push(c);
    });
  });
  const others = all.filter(c => c.id !== selfId && !probes[c.id]);

  const changed=[],stable=[];
  for(const c of others){
    const dc=devCache[c.id], sig=JSON.stringify([c.path,c.isOn,c.upstream,c.routeIssue,c.devName,c.ownLatency]);
    (dc && dc.sig===sig?stable:changed).push(c);
    if(dc)dc.sig=sig;
  }
  dirtyCount=changed.length;
  const priority=changed.concat(stable);
  // forget cached facts about devices that are gone
  const alive = {};
  all.forEach(c => { alive[c.id] = 1; });
  Object.keys(syncInfo).forEach(id => { if (!alive[id]) dropInfo(id); });
  [profiles, devCache].forEach(cache => Object.keys(cache).forEach(id => { if (!alive[id]) delete cache[id]; }));

  // which of Live's own devices are locked to the beat right now, read from their settings
  let ci = 0;
  for (const c of priority) {
    progress = "device " + (++ci) + " of " + others.length;
    c.syncWhy = "";
    if (c.isPlugin || /^Mx/.test(c.cls) || /GroupDevice$/.test(c.cls)) continue;   // racks: macros can't be synced
    yield;
    if (/BeatRepeat/.test(c.cls)) { c.syncWhy = "it repeats on the beat grid"; continue; }
    c.syncWhy = yield* beatLock(c);
    c.synced = !!c.syncWhy || !!linkFor(c.path);      // a linked device stays listed, e.g. switched to free-running
  }
  // which knob fixes each device that can be tempo-synced
  ci = 0;
  for (const c of priority) {
    progress = "device " + (++ci) + " of " + others.length;
    c.suggest = null;
    if (!c.synced) { c.prof = null; continue; }
    yield;
    c.prof = yield* profileFor(c);
  }
  if (DIAG_STEPS) others.filter(c => /PDC Test/.test(c.trackName)).forEach(c => {
    const si = syncInfo[c.id];
    dlog("TEST " + c.devName + " cls=" + c.cls + " on=" + c.isOn + " own=" + c.ownLatency + " up=" + c.upstream + " why=" + c.syncWhy + " synced=" + c.synced +
      " prof=" + (c.prof && c.prof.kind) + " sw=" + (si ? si.sw.map(x => x.nm).join("/") : "-") + " amt=" + (si ? si.amt.length : "-"));
  });
  links.forEach(l => { if (l.runtime) l.runtime.split(",").forEach(id => { apiSeen[id] = 1; }); });   // still read between sweeps
  Object.keys(apis).forEach(id => { if (!apiSeen[id]) { release(apis[id]); delete apis[id]; } });
  snap = { all, others, SR };
}

function finish() {
  try { finishInner(); }
  catch (e) {
    post("PDC Helper error: " + e + (e && e.stack ? "\n" + e.stack : "") + "\n");
    dlog("finish error: " + e + " " + (e && e.stack));
    restoreAllLinks();scanErr = "Error: " + String(e && e.message || e) + (e && e.lineNumber ? " (line " + e.lineNumber + ")" : "");
    snapBad = true;
    render();
  }
}
let snapBad = false;
function finishInner() {
  if(finishing)rescanSoon();
  const g=finishSteps();while(!g.next().done){}
}
function* finishSteps() {
  snapBad = false;
  const all = snap.all, others = snap.others, SR = snap.SR;
  allOrder = all;
  allCands = others;

  const byId=new Map(others.map(c=>[c.id,c]));
  if(!Object.keys(ignoredIds).length)others.forEach(c=>{if(ignore.includes(keyOf(c)))ignoredIds[c.id]=true;});
  ignore=others.filter(c=>ignoredIds[c.id]).map(keyOf);
  if(selected){
    const c=byId.get(selected.id);
    if(!c){endCompare();selected=null;menuIds=[];}
    else Object.assign(selected,{path:c.path,devName:c.devName,trackName:c.trackName});
  }
  links.forEach(l=>{
    const c=l.did?byId.get(l.did):others.find(o=>o.path===l.path && o.devName===l.devName && o.trackName===l.trackName);
    if(!c){slotFree(l);l.missing=true;return;}
    if (l.path !== c.path && l.origin === "auto") {
      slotFree(l);
      l.missing = true;
      return;
    }
    Object.assign(l,{did:c.id,cand:c,path:c.path,trackName:c.trackName,devName:c.devName,missing:false});
  });
  const lost=links.filter(l=>l.missing && l.origin!=="auto");
  if(lost.length)notice={text:"Removed "+lost.length+" missing link(s). Relink after undo.",good:false,until:Date.now()+8000};
  links=links.filter(l=>!l.missing);
  others.forEach(c => { c.suggest = null; });
  otherFixer = findOtherFixer();
  // auto-link known devices; suggest a knob for the rest
  const suggestOne=c=>{
    if (ignoredIds[c.id] || !c.prof || c.prof.phaseIdx < 0 || representative(c.path)) return;
    if (c.prof.kind === "known") {
      if (!autoOn || !isActive || otherFixer || ignoredIds[c.id]) return;
      const ppath = c.path + " parameters " + c.prof.phaseIdx;
      if (blockedReason(ppath)) return;
      L.path = ppath;
      if (isNaN(displayOf(ppath, num((apiCalls++,L.get("value")))))) return;
      if(!validDevice(c))return; const autoLink={ did:c.id,path: c.path, devName: c.devName, trackName: c.trackName, paramIdx: c.prof.phaseIdx,
        paramName: c.prof.phaseName, mode: modeFor(c.prof), cycle: CYCLE_AUTO, rate: c.prof.rate,
        lastDelta: 0, origin: "auto", cand: c, missing: false }; if(capture(autoLink,c))links.push(autoLink);
    } else if (c.prof.kind === "guess" && c.upstream > 0) {
      c.suggest = c.prof;
    }
  };
  for(const c of others){if(c.prof)yield; suggestOne(c);}

  if(comparing && (otherFixer||!isActive||!validDevice(comparing.l.cand)||comparing.temp&&(!byId.has(comparing.l.did)||byId.get(comparing.l.did).routeIssue)))endCompare();
  const queue=[];
  const prepare=l=>{
    l.correctionMs=l.cand.upstream/SR*1000;
    if(comparing && comparing.l===l)return;
    if(!isActive||otherFixer||!l.cand.isOn){restoreLink(l);l.note="off";return;}
    applyLink(l,queue);
    l.automated=l.slot>=0&&isAutomated(l);
  };
  for(const l of links){yield;prepare(l);}
  queue.sort((a,b)=>Number(a.l.origin==="auto")-Number(b.l.origin==="auto"));
  queue.slice(MOD_SLOTS).forEach(x=>{slotFree(x.l);x.l.note="limit";});
  // A fast pass can supersede a queued value while a large sweep yields.
  for(const job of queue.slice(0,MOD_SLOTS)){
    if(job.serial===job.l.checkSerial && !(comparing&&comparing.l===job.l))sendPlan(job);
  }
  // a slot whose link is gone must not keep modulating its knob
  for (let k = 0; k < MOD_SLOTS; k++) {
    const sl = slots[k];
    if (sl && sl.owner && links.indexOf(sl.owner) < 0 && !(comparing && comparing.l === sl.owner)) {
      outlet(OUT_MOD,[k,"sync",0,0,0]);
  outlet(OUT_MOD, [k, "val", 0]); outlet(OUT_MOD, [k, "id", 0]); slots[k] = null;
    }
  }
  saveLinks();

  // every device's status, the size of each view, and what's new since the last sweep
  stOf = {};
  others.forEach(c => { stOf[c.path] = rowView(c, SR).st; });
  const now = Date.now();
  const earlyNow = others.filter(needsFix).map(c => c.id);
  const attnNow = others.filter(c => attention(c)).map(c => c.id);
  if (prevEarly) {
    // only devices PDC Helper can do something about (a plug-in with no timing knob isn't news)
    const fresh = others.filter(c => earlyNow.indexOf(c.id) >= 0 && prevEarly.indexOf(c.id) < 0 && (isFixed(c) || attention(c)));
    if (fresh.length) notice = noticeFor(fresh, SR, now);
    // NEW marks what changed by itself; not the device you're looking at (e.g. one you just unlinked)
    const selId = selected ? (others.find(c => c.path === selected.path) || {}).id : null;
    attnNow.forEach(id => { if (prevAttn.indexOf(id) < 0 && id !== selId) newAt[id] = now; });
  }
  Object.keys(newAt).forEach(id => { if (now - newAt[id] > NEW_MS || attnNow.indexOf(id) < 0) delete newAt[id]; });
  prevEarly = earlyNow; prevAttn = attnNow;
  if (rescanAsked) {
    rescanAsked = false;
    notice = { text: "Rescanned · " + all.length + " device" + (all.length === 1 ? "" : "s") + " read", good: true, until: now + 4000 };
  }

  const sources = all.filter(c => c.ownLatency > 0);
  counts = {};
  for (let f = 0; f <= F_LAST; f++) counts[f] = f === F_SOURCES ? sources.length : others.filter(c => inView(c, f)).length;

  if (filterMode === F_SOURCES) {
    rows = sources.sort((a, b) => b.ownLatency - a.ownLatency);
    if(!finishing)render();
    return;
  }
  // the selected device stays listed while it's selected, even if it no longer matches the view
  rows = others.filter(c => inView(c, filterMode) || (selected && selected.path === c.path));
  if (sortMode) rows = rows.map((c, i) => [c, i]).sort((a, b) => (b[0].upstream - a[0].upstream) || (a[1] - b[1])).map(x => x[0]);
  if(!finishing)render();
}

// amber, blue or red: something you can or should act on
function attention(c) { const st = stOf[c.path]; return st === "early" || st === "suggest" || st === "warn"; }
function inView(c, f) {
  if (f === F_ALL) return true;
  if (f === F_EARLY) return c.upstream > 0 && c.synced && !(c.prof && c.prof.kind === "compensated");
  if (f === F_ATTN) return attention(c);
  if (f === F_FIXED) return !!representative(c.path);
  if (f === F_TRACK) return !!selTrackId && c.trackId === selTrackId;
  return !!c.synced || !!representative(c.path);
}
// "Gullfoss · Auto Pan now 23.7 ms early, applied"
function noticeFor(fresh, SR, now) {
  const src = [];
  fresh.forEach(c => aheadNames(c).split(", ").forEach(n => { if (n !== "unknown" && src.indexOf(n) < 0) src.push(n); }));
  const fixed = fresh.filter(isFixed).length, attn = fresh.filter(attention).length;
  let text;
  if (fresh.length === 1) {
    const c = fresh[0];
    text = c.devName.split(" › ").pop() + " now " + fmtMs(c.upstream / SR * 1000) + " early · " + (fixed ? "applied" : "needs attention");
  } else {
    text = fresh.length + " now early" + (fixed ? " · " + fixed + " applied" : "") + (attn ? " · " + attn + " to check" : "");
  }
  if (src.length) text += " (" + src.slice(0, 2).join(", ") + (src.length > 2 ? "…" : "") + ")";
  return { text, good: attn === 0 && fixed === fresh.length, until: now + NOTICE_MS };
}

// Another PDC Helper that is on and comes before this one in the Set wins;
// two would add their corrections together.
function peer(id,on){
 const key=String(id);
 if(key===selfId)return;
 if(on)peers[key]=Date.now();else delete peers[key];
}
// Auto Pan maintains its phase through synced rate automation. Anchor
// the shift to the initial rate for this playback pass only.
let playingNow=false, playEpoch=0;
function readTransport(song){
 const on=!!num((apiCalls++,song.get("is_playing")));
 if(on!==playingNow){playingNow=on;playEpoch++;}
}
// Only skip deep path resolution for an already verified native Auto Pan.
// Sample every control used by the timing formula. Revalidate the entire
// identity during each sweep and whenever the sampled state changes.
function nativeState(l){
 if(!l.runtime || l.paramName!=="LFO Offset" || !/^AutoPan/.test(l.cand.cls) || l.note || !(l.slot>=0) || !slots[l.slot] || slots[l.slot].owner!==l)return "";
 try{
   const d=apiFor(l.cand.id);
   if(String(d.id)!==String(l.cand.id)||!num((apiCalls++,d.get("is_active"))))return "";
   const state=[playEpoch,tempo,barBeats,l.correctionMs,l.runtime,l.path,l.cand.routeIssue];
   for(const id of l.runtime.split(",")){
     const a=apiFor(id);
     if(String(a.id)!==id)return "";
     state.push(num((apiCalls++,a.get("value"))),num((apiCalls++,a.get("state"))));
   }
   return JSON.stringify(state);
 }catch(e){return "";}
}
let idleUntil=0;
// Reading every linked effect 66 times a second cost about a tenth of a CPU core with nothing going on.
// While things are steady it looks every 60 ms; any change (tempo, a knob, play) or an automated
// control brings back the full rate.
const STEADY_MS=60, QUICK_MS=15, QUICK_FOR=2000;
let quickUntil=0;
const planKey=l=>(l.plan?l.plan.key:"")+"|"+l.note+"|"+l.lastDelta;
// the light check for steady times: just the values the correction is worked out from. Everything else
// (is it still the same device, on, unmapped) is looked at in full once a second and in every sweep.
const FULL_MS=1000;
function valuesOf(l){
 if(!l.runtime||!(l.slot>=0)||l.note&&!/^partial/.test(l.note))return "";
 return [playEpoch,tempo,barBeats,l.correctionMs,l.runtime].concat(l.runtime.split(",").map(id=>num((apiCalls++,apiFor(id).get("value"))))).join();
}
function isAutomated(l){
 return !!l.runtime && l.runtime.split(",").some(id=>num((apiCalls++,apiFor(id).get("automation_state")))===1);
}
function fastUpdate(){
 const now=Date.now();
 if(now-lastPing>=500){
  lastPing=now;
  outlet(7,["peer",Number(selfId),isActive?1:0]);
  if(snap){
   const leader=findOtherFixer();
   if(leader!==otherFixer){otherFixer=leader;refresh();}
  }
 }
 if(!isActive||otherFixer||!snap||snapBad||!links.length)return;
 const quick=now<quickUntil||!!comparing||links.some(l=>l.automated);
 if(now-lastFast<(quick?QUICK_MS:STEADY_MS))return;
 lastFast=now;
 readTransport(apiFor(songId));
 if(!playingNow && now<idleUntil && !comparing)return;
 idleUntil=playingNow?0:now+75;
 const bpm=num((apiCalls++,apiFor(songId).get("tempo")));
 const changed=bpm>0&&bpm!==tempo;
 if(changed){tempo=bpm;quickUntil=now+QUICK_FOR;}
 let redraw=changed;
 const activeLinks=links.filter(l=>l.correctionMs && l.cand && l.cand.isOn && l.note!=="limit");
 const n=activeLinks.length;
 for(let k=0;k<Math.min(quick?2:Math.max(2,Math.ceil(n/8)),n);k++){
  const l=activeLinks[cursor++%n];
  if(!l.cand||!l.cand.isOn||!l.correctionMs||l.note==="limit"||comparing&&comparing.l===l)continue;
  const old=l.note,prev=l.lastDelta;
  if(!quick){
   const v=valuesOf(l);
   if(v&&v===l.calmStamp&&now-l.fullAt<FULL_MS)continue;
   l.calmStamp=v;l.fullAt=now;
  }
  const stamp=nativeState(l);
  if(stamp && stamp===l.fastStamp)continue;
  const was=planKey(l);
  applyLink(l);
  if(was!==planKey(l))quickUntil=now+QUICK_FOR;
  l.fastStamp=stamp;
  if(old!==l.note||prev!==l.lastDelta)redraw=true;
 }
 if(redraw){
   stOf={};allCands.forEach(c=>{stOf[c.path]=rowView(c,sampleRate||48000).st;});
   counts[F_ATTN]=allCands.filter(attention).length;
   if(filterMode===F_ATTN)rows=allCands.filter(c=>attention(c)||selected&&c.id===selected.id);
   render();
  }
}
function findOtherFixer(){
 for(const c of allOrder){
  if(c.id===selfId)return "";
  if(c.isOn && /^Mx/.test(c.cls) && peers[c.id] && Date.now()-peers[c.id]<4000)return c.devName+" on "+c.trackName;
 }
 return "";
}

const Z = { n: 0, src: [] };
function lmax(a, b) { return b.n > a.n ? b : a; }
function ladd(a, b) { return b.n === 0 ? a : a.n === 0 ? b : { n: a.n + b.n, src: a.src.concat(b.src) }; }

// Walk a device chain starting `upstream` (latency already in front of it).
// Returns the latency at the end of the chain, measured from the chain's own
// input (so a track's chain starts at Z). Each device records what's in front
// of it in localUpstream.
// A device's class and whether it can hold chains never change, so they're read once.
let devCache = {};
function cachedName(id, A) {
  let dc = devCache[id];
  if (!dc) dc = devCache[id] = {};
  if (dc.name === undefined || sweepNo - dc.nameAt >= NAME_EVERY) { dc.name = str((apiCalls++,A.get("name"))); dc.nameAt = sweepNo; }
  return dc.name;
}

function* walkChain(container, path, upstream, prefix, out, srCb) {
  const ids = idsOf(container, "devices");
  let acc = upstream;
  for (let i = 0; i < ids.length; i++) {
    yield;
    const id = ids[i];
    const dpath = path + " devices " + i;
    const A = apiFor(id);
    let dc = devCache[id];
    if (!dc || dc.cls === undefined) {
      dc = devCache[id] = Object.assign(dc || {}, { cls: str((apiCalls++,A.get("class_name"))), chains: num((apiCalls++,A.get("can_have_chains"))) !== 0 });
    }
    const name = cachedName(id, A);
    const cls = dc.cls;
    const isOn = num((apiCalls++,A.get("is_active"))) !== 0;
    const own = num((apiCalls++,A.get("latency_in_samples")));
    if (own > 0 && !sampleRate) srCb(own, num((apiCalls++,A.get("latency_in_ms"))));
    const canChains = dc.chains;
    const isPlugin = /PluginDevice/.test(cls);
    out.push({
      id, path: dpath, devName: prefix + name, cls, isOn, isPlugin,
      localUpstream: acc, ownLatency: own,
      // plug-ins and Max for Live devices can't be read reliably, so they always count;
      // Live's own devices are checked from their settings in doScan (beatLock)
      synced: isPlugin || /^Mx|BeatRepeat/.test(cls),
    });
    let next = ladd(acc, own > 0 ? { n: own, src: [id] } : Z);
    if (canChains) {
      // parallel chains are aligned to the slowest one; Drum Rack return chains come after them
      const cids = idsOf(A, "chains");
      let chainMax = acc;
      for (let c = 0; c < cids.length; c++) {
        const CA = apiFor(cids[c]);
        const cname = cachedName(cids[c], CA);
        chainMax = lmax(chainMax, yield* walkChain(CA, dpath + " chains " + c, acc, prefix + name + " › " + cname + " › ", out, srCb));
      }
      const rids = /DrumGroup/.test(cls) ? idsOf(A, "return_chains") : [];
      let retMax = chainMax;
      for (let r = 0; r < rids.length; r++) {
        const RA = apiFor(rids[r]);
        const rname = cachedName(rids[r], RA);
        retMax = lmax(retMax, yield* walkChain(RA, dpath + " return_chains " + r, chainMax, prefix + name + " › " + rname + " › ", out, srCb));
      }
      next = lmax(next, lmax(chainMax, retMax));
    }
    acc = next;
  }
  return acc;
}

// ---------------------------------------------------------------- device profiles

// Which parameter shifts a device's cycle, in what unit, and where its rate is.
// ---- beat-lock detection for Live's own devices
// A device is locked to the beat when one of its modulation sync settings is on:
// "LFO Mode: Synced", "LFO Sync: On", "Retrigger Mode: Sync" and so on.
// Delay-time sync (Delay, Echo, Grain Delay, Filter Delay, Roar's feedback) is
// left out: it sets a length measured from the incoming audio, not a place on the beat.
let syncInfo = {};
const SYNC_NAME = /mode|sync|retrig/i;
const SYNC_SKIP = /(^|\s)[lr](\s|$)|^[123] |delay|dly|^fb\b|feedback|swing|quantiz|unit|channel|smoothing|ping|type|^mode$/i;
const SYNC_ON = /^(sync|synced|triplet|dotted|16th|sixteenth|16th triplet|16th dotted|beat|beats)$/i;
const LFO_AMOUNT = /^lfo\s*>|<\s*mod$/i;          // Delay "LFO > Filter", Echo "Flt < Mod": routing amounts

// a handle that follows the parameter itself, even if its device moves
function paramApi(path) { return lapi(find(path).id); }
// forget a device's parameter handles, giving them back to the pool
function dropInfo(id) {
  const si = syncInfo[id];
  if (si) { si.sw.forEach(s => release(s.api)); si.amt.forEach(release); }
  delete syncInfo[id];
}

// Every device of one kind (all Auto Filters, all Roars ...) has the same parameter list, so the
// names are read once per kind, not once per device: in a Set with a thousand devices that's
// a few dozen kinds instead of tens of thousands of reads.
let kindInfo = {};
function* syncInfoFor(c) {
  const cached = syncInfo[c.id];
  // Grouping can keep a device ID while replacing its parameter handles.
  if (cached && cached.n > 0 && cached.path === c.path) return cached;
  if (cached) { delete profiles[c.id]; dropInfo(c.id); }
  // Count the parameters; don't ask for the list of them: in Live 12 that list takes
  // ~650 ms for a big device like EQ Eight and freezes Live while it's being made.
  const n = op("param count of " + c.devName + " (" + c.cls + ")", () => safeCount(c.path,"parameters"));
  const key = c.cls + ":" + n;
  const pp = k => c.path + " parameters " + k;
  let K = kindInfo[key];
  if (!K) {
    const sw = [], amt = [];
    let modeK = -1, retrigK = -1;
    for (let k = 0; k < n; k++) {
      if (k % 6 === 5) yield;
      // (Live ignores L.path = "id N", so parameters are reached by their path)
      L.path = pp(k);
      const PA = L;
      const nm = op("name " + k + " of " + c.devName, () => str((apiCalls++,PA.get("name"))));
      if (nm === "Mode") modeK = k;
      if (LFO_AMOUNT.test(nm)) amt.push(k);
      if (!SYNC_NAME.test(nm) || SYNC_SKIP.test(nm)) continue;
      if (num((apiCalls++,PA.get("is_quantized"))) === 0) continue;
      if (/retrigger mode/i.test(nm)) retrigK = k;
      sw.push({ k, nm });
    }
    K = kindInfo[key] = { sw, amt, modeK, retrigK, disp: {} };
    if (DIAG_STEPS) dlog("KIND " + key + " sw=" + sw.map(x => x.nm).join("/"));
  }
  const P = k => op("switch param " + k + " of " + c.devName, () => paramApi(pp(k)));
  return (syncInfo[c.id] = { path:c.path, n, pp, sw: K.sw.map(x => ({ k: x.k, nm: x.nm, api: P(x.k) })),
    amt: K.amt.map(P), modeK: K.modeK, retrigK: K.retrigK, disp: K.disp });
}

function* beatLock(c) {
  const info = yield* syncInfoFor(c);
  if (!info.sw.length) return "";
  // how a switch's value is displayed doesn't change, so it's asked for once per value
  const shown = k => {
    const s = info.sw.find(x => x.k === k);
    let raw;
    if (s) raw = num((apiCalls++,s.api.get("value")));
    const PA = s ? s.api : find(info.pp(k));
    if (!s) raw = num((apiCalls++,PA.get("value")));
    const key = k + ":" + raw;
    if (!(key in info.disp)) info.disp[key] = str((apiCalls++,PA.call("str_for_value", raw))).trim();
    return info.disp[key];
  };
  // an LFO whose routing amounts are all at 0 isn't doing anything
  if (info.amt.length && info.amt.every(a => Math.abs(num((apiCalls++,a.get("value")))) < 1e-6)) return "";
  for (const s of info.sw) {
    const v = shown(s.k);
    const on = SYNC_ON.test(v) || (/sync$/i.test(s.nm) && /^on$/i.test(v));
    if (!on) continue;
    if (num((apiCalls++,s.api.get("state"))) === 1) continue;                // inactive in the current mode
    if (s.k === info.retrigK && info.modeK >= 0 && !/retrig/i.test(shown(info.modeK))) continue;   // Spectral Time: retrigger off
    return s.nm + ": " + v;
  }
  return "";
}

// Plug-ins (and Live devices) of one kind have the same parameters, so the knob search is done
// once per kind. A kind is recognized by its parameter count and a few parameter names.
let profileKinds = {};
function* profileFor(c) {
  const cached = profiles[c.id];
  if(cached && cached.n>0 && cached.path===c.path && sweepNo-cached.at<4 && !rescanAsked)return cached.prof;
  const n = safeCount(c.path, "parameters");
  if (cached && cached.n === n && n>0 && cached.path===c.path && (!(c.isPlugin || /^Mx/.test(c.cls)) || sweepNo-cached.at<5)) return cached.prof;
  const pname = k => { L.path = c.path + " parameters " + k; return str((apiCalls++,L.get("name"))); };
  const kindKey = (c.isPlugin || /^Mx/.test(c.cls)) ? "" : c.cls + ":" + n + ":" + (n ? [0, n >> 1, n - 1].map(pname).join("|") : "") + (/^Mx/.test(c.cls) ? ":" + c.devName.split(" › ").pop() : "");
  if (kindKey && profileKinds[kindKey]) { profiles[c.id] = { n, path:c.path,at:sweepNo,prof: profileKinds[kindKey] }; return profileKinds[kindKey]; }
  yield;
  const names = [];
  for (let k = 0; k < n; k++) { if (k % 12 === 11) yield; op("profile name " + k + " of " + c.devName + " (" + c.cls + ")", () => { L.path = c.path + " parameters " + k; names.push(str((apiCalls++,L.get("name")))); }); }
  const idx = nm => names.indexOf(nm);
  let prof;
  if (/AutoPan|AutoFilter/.test(c.cls) && idx("LFO Offset") >= 0 && idx("LFO Mode") >= 0) {
    prof = { kind: "known", phaseIdx: idx("LFO Offset"), phaseName: "LFO Offset", unit: "deg", sign: -1,
             rate: { type: "mode", mode: idx("LFO Mode"), synced: idx("LFO Synced"), six: idx("LFO 16th") } };
  } else if (/Shifter/.test(c.cls) && idx("LFO Offset") >= 0 && idx("LFO Sync") >= 0) {
    prof = { kind: "known", phaseIdx: idx("LFO Offset"), phaseName: "LFO Offset", unit: "deg", sign: -1,
             rate: { type: "onoff", on: idx("LFO Sync"), synced: idx("LFO Synced") } };
  } else if (/Phaser|AutoShift/.test(c.cls)) {
    prof = { kind: "none", phaseIdx: -1, why: "its LFO has no offset control" };
  } else if (/^Mx/.test(c.cls) && (/^(LFO|Shaper|Shaper MIDI|Envelope Follower)$/.test(c.devName.split(" › ").pop()) ||
             (idx("Time Mode") >= 0 && idx("Depth") >= 0 && idx("Jitter") >= 0 && idx("Phase") >= 0))) {
    // Live's own modulators: Live lines their modulation up with the audio (measured), so nothing to correct
    prof = { kind: "compensated", phaseIdx: -1, why: "Live already lines up its modulation" };
  } else if (/BeatRepeat/.test(c.cls)) {
    prof = { kind: "none", phaseIdx: -1, why: "it follows the song position directly" };
  } else {
    // In Live's own devices a knob called just "Phase" (Echo, Corpus, Chorus...) sets how far apart the
    // left and right LFOs run, not where the LFO is in time, so only an "Offset" knob counts there.
    prof = yield* guessProfile(c.path, names, !c.isPlugin && !/^Mx/.test(c.cls));
  }
  profiles[c.id] = { n, path:c.path,prof, at:sweepNo };
  if(kindKey) profileKinds[kindKey] = prof;
  return prof;
}

// Best guess for an unknown device: a phase / offset knob that shows ° or %,
// plus a rate knob that shows a note value. Only ever offered as a suggestion.
function* guessProfile(path, names, liveDevice) {
  let rates=[]; let best = -1, bestScore = 0, bestUnit = "", rateIdx = -1;
  for (let k = 0; k < names.length; k++) {
    if (k % 6 === 5) yield;
    const nm = names[k];
    const ppath = path + " parameters " + k;
    L.path = ppath;
    const quant = num((apiCalls++,L.get("is_quantized"))) !== 0;
    const disp = displayStr(ppath, num((apiCalls++,L.get("value"))));
    if (/rate|sync|div|speed|length|beat|time/i.test(nm) && !/delay|echo|reverb/i.test(nm) && parseBeats(disp,false)>0) rates.push(k);
    if (quant || /stereo offset|env(?:elope)? shift/i.test(nm)) continue;
    const unit = /°|deg/i.test(disp) ? "deg" : /%/.test(disp) ? "pct" : "";
    if (liveDevice && !/offset/i.test(nm)) continue;
    let s = 0;
    if (/phase/i.test(nm)) s += 3;
    if (/offset|shift|start/i.test(nm)) s += unit === "deg" ? 3 : 1;
    if (/lfo|mod|cycle/i.test(nm) && s > 0) s += 1;
    if (unit === "deg") s += 2; else if (unit !== "pct") s -= 3;
    if (/stereo|spread|width|spin|l\/r|diff|invert|mix|amount|depth|level|gain|vol/i.test(nm)) s -= 6;
    if (s > bestScore) { bestScore = s; best = k; bestUnit = unit; }
  }
  if (best < 0 || bestScore < 4) return { kind: "none", phaseIdx: -1, why: liveDevice ? "its LFO has no timing offset control" : "no phase or offset control found" };
  const group = n => ((n.match(/(?:lfo|mod|osc|env)\s*\d+/i)||[""])[0]).toLowerCase().replace(/\s/g,"");
  const paired=rates.filter(k=>group(names[k])===group(names[best]));
  if(paired.length===1) rateIdx=paired[0];
  return { kind: "guess", phaseIdx: best, phaseName: names[best], unit: bestUnit, sign: -1,
           rate: rateIdx >= 0 ? { type: "param", idx: rateIdx } : null };
}

// Current cycle length in beats, from the device's own controls.
// > 0 beats; 0 = free-running LFO (nothing to line up); -1 = can't tell.
function rateBeats(path, rate) {
  const disp = k => { const p = path + " parameters " + k; L.path = p; return displayStr(p, num((apiCalls++,L.get("value")))); };
  if (rate.type === "mode") {
    const m = disp(rate.mode).toLowerCase();
    if (/16th|sixteenth/.test(m) && rate.six >= 0) { const v = parseFloat(disp(rate.six)); return v > 0 ? v / 4 : -1; }
    if (/synced|triplet|dotted/.test(m) && rate.synced >= 0) {
      const b = parseBeats(disp(rate.synced), true);
      if (b <= 0) return -1;
      return /triplet/.test(m) ? b * 2 / 3 : /dotted/.test(m) ? b * 1.5 : b;
    }
    return 0;
  }
  if (rate.type === "onoff") {
    if (!/^on$/i.test(disp(rate.on).trim())) return 0;
    const b = parseBeats(disp(rate.synced), true);
    return b > 0 ? b : -1;
  }
  if (rate.type === "param") { const b = parseBeats(disp(rate.idx), false); return b > 0 ? b : -1; }
  return -1;
}

// "1/8" "1/4 D" "1/8T" "3/16" "2 bars"; bare "4" "1.5" (whole notes) only when allowBare
function parseBeats(s, allowBare) {
  s = String(s).trim().toLowerCase();
  let m = s.match(/^(\d+(?:\.\d+)?)\s*bars?$/);
  if (m) return parseFloat(m[1]) * barBeats;
  m = s.match(/^(\d+)\s*\/\s*(\d+)\s*(d|t|\.|dotted|triplet)?$/);
  if (m) {
    let b = 4 * Number(m[1]) / Number(m[2]);
    if (m[3] === "d" || m[3] === "." || m[3] === "dotted") b *= 1.5;
    if (m[3] === "t" || m[3] === "triplet") b *= 2 / 3;
    return b;
  }
  if (allowBare) { m = s.match(/^(\d+(?:\.\d+)?)$/); if (m) return parseFloat(m[1]) * 4; }
  return 0;
}

// ---------------------------------------------------------------- applying

function blockedReason(ppath) {
  L.path = ppath;
  if (num((apiCalls++,L.get("state"))) === 2) return "mapped to a macro";
  return "";
}

// Automation on the controls that set a linked device's LFO rate. The correction is worked out
// for the rate last read, so an export (or fast changes) can't follow rate automation.
const RATE_AUTO = "rate automated · check by ear";
function rateAutomated(l) {
  const r = l.rate;
  if (!r || l.customBeats || l.customMs || l.cycle !== CYCLE_AUTO) return false;
  const idx = [r.mode, r.six, r.synced, r.on, r.idx].filter(i => typeof i === "number" && i >= 0);
  for (const i of idx) {
    L.path = l.path + " parameters " + i;
    if (num((apiCalls++,L.get("automation_state"))) === 1) return true;
  }
  return false;
}

function cycleBeatsFor(l) {
  if (l.cycle === CYCLE_AUTO && l.rate) return rateBeats(l.path, l.rate);
  if(l.cycle===CYCLE_AUTO) return -1;
  if(l.cycle>=4 && l.cycle<=6) return barBeats*Math.pow(2,l.cycle-4);
  return CYCLES[l.cycle] || -1;
}

function deltaFor(l) {
  const m = MODES[l.mode] || MODES[3];
  const ms = l.correctionMs || 0;
  l.cycleBeats = null;
  if (m.unit === "ms") return m.sign * ms;
  if(l.customMs>0) return m.sign*ms/l.customMs*(l.period || (m.unit==="deg"?360:100));
  let cb = l.customBeats || cycleBeatsFor(l);
  const anchor = playingNow && cb>0 && !l.customBeats && l.cycle===CYCLE_AUTO &&
    l.cand && /^AutoPan/.test(l.cand.cls) && l.rate && l.rate.type==="mode" && l.paramName==="LFO Offset";
  if(anchor){
    if(l.anchorEpoch!==playEpoch){l.anchorEpoch=playEpoch;l.initialCycle=cb;}
    cb=l.initialCycle;
  }else l.anchorEpoch=-1;
  l.cycleBeats = cb;
  if (cb === 0) { l.note = "free"; return 0; }
  if (cb < 0) { l.note = "cycle?"; return 0; }
  const beats = ms / 1000 * tempo / 60;
  return m.sign * (beats / cb) * (l.period || (m.unit === "deg" ? 360 : 100));
}

// ---- modulation slots (one live.modulate~ each)
function slotFor(l) {
  if (l.slot !== undefined && l.slot >= 0 && slots[l.slot] && slots[l.slot].owner === l) return l.slot;
  for (let k = 0; k < MOD_SLOTS; k++) {
    if (!slots[k] || !slots[k].owner) { slots[k] = { owner: l, pid: 0, val: null }; l.slot = k; return k; }
  }
  l.slot = -1;
  return -1;
}
function slotSet(k, pid, val) {
  const s = slots[k];
  if (s.pid !== pid) { if(s.pid)outlet(OUT_MOD,[k,"val",0]); outlet(OUT_MOD, [k, "id", Number(pid)]); s.pid = pid; s.val = null; }
  if (s.val === null || Math.abs(s.val - val) > 1e-7) { outlet(OUT_MOD, [k, "val", val]); s.val = val; }
}
function slotFree(l) {
  const k = l.slot;
  if (k === undefined || k < 0 || !slots[k] || slots[k].owner !== l) return;
  outlet(OUT_MOD,[k,"sync",0,0,0]);
  outlet(OUT_MOD, [k, "val", 0]);
  outlet(OUT_MOD, [k, "id", 0]);
  slots[k] = null;
  l.slot = -1;
}

function validDevice(c){if(!c)return false; L.path=c.path; return String(L.id)===String(c.id);}
function validMenu(c,k){
 if(!validDevice(c)||!menuIds[k])return false;
 L.path=c.path+" parameters "+k;
 return Number(L.id)>0 && Number(L.id)===menuIds[k][0] && str((apiCalls++,L.get("name")))===menuIds[k][1];
}
function identity(l,c){
 if(!validDevice(c))return null;
 const indices=[l.paramIdx];
 if(l.rate) for(const k of ["mode","synced","six","on","idx"])if(l.rate[k]>=0)indices.push(l.rate[k]);
 const ids=[], meta=[c.cls];
 for(const k of indices){
  L.path=c.path+" parameters "+k;
  const id=Number(L.id);
  if(!(id>0))return null;
  ids.push(id);
  meta.push([str((apiCalls++,L.get("name"))),num((apiCalls++,L.get("min"))),num((apiCalls++,L.get("max"))),num((apiCalls++,L.get("is_quantized")))]);
 }
 return {fp:JSON.stringify(meta),ids:ids.join(","),name:meta[1][0],pid:ids[0]};
}
function capture(l,c){
 const f=identity(l,c);
 if(!f || (l.paramName && l.paramName!==f.name))return false;
 Object.assign(l,{fp:f.fp,runtime:f.ids,paramName:f.name,did:c.id,cand:c});
 return true;
}
function sendPlan(x){
 const l=x.l,k=slotFor(l);
 if(k<0){l.note="limit";l.lastDelta=0;return;}
 slotSet(k,x.pid,x.mod);
 // Native Auto Pan can follow host BPM during accelerated rendering.
 // Configure the Max arithmetic once, with no Live API reads on tempo ticks.
 const sig=x.sync ? x.sync.join(":") : "";
 if(slots[k].sync!==sig){
   outlet(OUT_MOD,[k,"sync",...(x.sync || [0,0,0])]);
   slots[k].sync=sig;
 }l.lastDelta=x.delta;
}
function applyLink(l,queue){
  l.fastStamp="";l.checkSerial=(l.checkSerial||0)+1;
 const stop=why=>{slotFree(l);l.lastDelta=0;l.rest=0;l.note=why;l.warn="";};
 try{
  l.note="";
  if(hold && l.did===hold)return stop("");       // off for a reading
  if(l.cand.routeIssue)return stop(l.cand.routeIssue);
  if(!queue && !num((apiCalls++,apiFor(l.cand.id).get("is_active"))))return stop("off");
  if(!l.correctionMs)return stop("");
  if(!l.fp)return stop("legacy link · relink");
  const f=identity(l,l.cand);
  if(!f || f.fp!==l.fp || (l.runtime && l.runtime!==f.ids))return stop("controls changed · relink");
  l.runtime=f.ids;
  const p=l.path+" parameters "+l.paramIdx, block=blockedReason(p);
  if(block)return stop(block);
  const cur=num((apiCalls++,L.get("value"))),lo=num((apiCalls++,L.get("min"))),hi=num((apiCalls++,L.get("max")));
  const delta=deltaFor(l);
  if(l.note)return stop(l.note);
  if(!Number.isFinite(delta)||hi<=lo)return stop("invalid range");
  if(Math.abs(delta)<1e-8)return stop("");
  const unit=MODES[l.mode].unit, period=l.period||(unit==="deg"?360:100);
  const key=[f.ids,cur,delta,unit,period,l.paramName==="LFO Offset" && /^AutoPan/.test(l.cand.cls) ? "" : displayStr(p,cur)].join("|");
  let x=l.plan;
  if(!x || x.key!==key || Date.now()-x.at>4000){
   const base=displayOf(p,cur), low=displayOf(p,lo), high=displayOf(p,hi);
   if(![base,low,high].every(Number.isFinite)||low===high)return stop("unreadable range");
   if(unit!=="ms" && Math.abs(high-low)<period*0.99)return stop("check phase range");
   const disp=displayStr(p,cur);
   if((unit!=="ms" && /ms|hz|db|\bsec/i.test(disp))||(unit==="ms" && /°|%|hz|db|\bsec|\ds$/i.test(disp))||(unit==="deg" && /%/.test(disp))||(unit==="pct" && /°/.test(disp)))return stop("check units");
   let target=base+delta;
   if(unit!=="ms"){
    const min=Math.min(low,high),max=Math.max(low,high);
    const a=Math.ceil((min-target)/period),b=Math.floor((max-target)/period);
    if(a>b)return stop("phase outside range");
    target+=period*Math.max(a,Math.min(b,Math.round((base-target)/period)));
   }
   // Native LFO Offset is linear. Avoid inverse lookup through a rounded display.
   const linear = l.cand.prof && l.cand.prof.kind==="known" && l.paramName==="LFO Offset"
     && unit==="deg" && period===360 && low===0 && high===360;
   let raw;
   if (linear) {
     const phase = ((cur-lo)/(hi-lo) + delta/360) % 1;
     raw = lo + (phase<0 ? phase+1 : phase)*(hi-lo);
   } else raw=rawForDisplay(p,target,"bounded");
   if(!Number.isFinite(raw))return stop("unreadable target");
   const got=linear ? target : displayOf(p,raw);
   if(!Number.isFinite(got))return stop("unreadable target");
   const err=Math.abs(got-target);
   // A knob that moves in whole steps lands on the nearest one: that's corrected, with a little left over
   // (rest, in ms: + late, - early). A knob that runs out of range, or steps so coarse that most of the
   // latency is left, only corrects part of it.
   const off=err>(unit==="ms"?0.05:period/3600), restMs=(got-target)*Math.sign(delta)*l.correctionMs/Math.abs(delta);
   const inRange=target>=Math.min(low,high)-1e-6 && target<=Math.max(low,high)+1e-6;
   const nearest=off && inRange && Math.abs(raw-cur)>1e-8 && Math.abs(restMs)<=l.correctionMs/2;
   const note=off&&!nearest?"partial · "+(+err.toFixed(2))+unitSym(l)+" short":"";
   // Native LFO Offset targets follow host tempo by signal, so offline renders track tempo changes.
   const sync=linear && TEMPO_SYNCED.test(l.cand.cls) && !l.customMs && l.cycleBeats>0
     ? [1,(cur-lo)/(hi-lo),delta/(360*tempo)] : null;
   x=l.plan={sync,key,at:Date.now(),pid:f.pid,mod:Math.max(-1,Math.min(1,(raw-cur)/(hi-lo))),delta:unit==="ms"?got-base:delta+got-target,note,rest:nearest&&Math.abs(restMs)>=0.05?restMs:0};
  }
  l.note=x.note;l.rest=x.rest;
  if(Math.abs(x.mod)<1e-8){stop(x.note);return;}
  // The correction stays applied (it's right at the rate last read); the row only warns.
  l.warn=rateAutomated(l)?RATE_AUTO:"";
  const job={...x,l,serial:l.checkSerial};
  if(queue)queue.push(job);else sendPlan(job);
 }catch(e){stop("read failed · rescan");}
}

function restoreLink(l) { slotFree(l); l.lastDelta = 0; }

function restoreAllLinks() { if(comparing){slotFree(comparing.l);comparing=null;} links.forEach(l => restoreLink(l)); }

function displayStr(ppath, raw) {
  L.path = ppath;
  return str((apiCalls++,L.call("str_for_value", raw)));
}
function displayOf(ppath, raw) {
  const s = displayStr(ppath, raw).replace(/−/g, "-").replace(",", ".");
  if(!/^[+\-]?\d/.test(s.trim()) || /\d\s*\//.test(s))return NaN;
  const m = s.match(/-?\d+(\.\d+)?/);
  return m ? parseFloat(m[0]) : NaN;
}

// Find the raw value whose display shows `target` (phase targets wrap).
// Native devices whose linear LFO Offset is driven from host tempo (RC7 adds Auto Filter and Shifter).
const TEMPO_SYNCED = /AutoPan|AutoFilter|Shifter/;
const rawMemo = new Map();
function rawForDisplay(ppath, target, unit) {
  const mk = ppath + "|" + target + "|" + unit, m0 = rawMemo.get(mk);
  if (m0 && Date.now() - m0.at < 20000) return m0.raw;
  const raw = rawForDisplayUncached(ppath, target, unit);
  if (rawMemo.size > 256) rawMemo.clear();
  rawMemo.set(mk, { raw, at: Date.now() });
  return raw;
}
function rawForDisplayUncached(ppath, target, unit) {
  L.path = ppath;
  const lo = num((apiCalls++,L.get("min"))), hi = num((apiCalls++,L.get("max")));
  const quant = num((apiCalls++,L.get("is_quantized"))) !== 0;
  const dlo = displayOf(ppath, lo), dhi = displayOf(ppath, hi);
  if (isNaN(dlo) || isNaN(dhi)) return null;
  if (unit === "deg" || unit === "pct") {
    const period = unit === "deg" ? 360 : 100;
    const lowD = Math.min(dlo, dhi);
    target = lowD + (((target - lowD) % period) + period) % period;
    if (target > Math.max(dlo, dhi)) target -= period;
  }
  target = Math.min(Math.max(target, Math.min(dlo, dhi)), Math.max(dlo, dhi));
  if(quant && hi-lo>128)return null;
  if (quant) {
    let best = null, bestErr = Infinity;
    for (let v = lo; v <= hi; v++) {
      const e = Math.abs(displayOf(ppath, v) - target);
      if (e < bestErr) { bestErr = e; best = v; }
    }
    return best;
  }
  const inc = dhi >= dlo;
  let a = lo, b = hi, hit = null;
  for (let k = 0; k < 18; k++) {
    const mid = (a + b) / 2;
    const v=displayOf(ppath,mid);if(!Number.isFinite(v))return null;if(v===target){hit=mid;break;}
    if ((v < target) === inc) a = mid; else b = mid;
  }
  // Some plug-ins only show (and use) whole steps, e.g. 1°. Bisection then ends on the
  // boundary between two steps, where the plug-in may round either way. Choose the
  // step nearest the target and aim for the middle of it.
  const da = displayOf(ppath, hit === null ? a : hit), db = displayOf(ppath, hit === null ? b : hit);
  if (!Number.isFinite(da) || !Number.isFinite(db)) return hit === null ? (a + b) / 2 : hit;
  const want = Math.abs(da - target) <= Math.abs(db - target) ? da : db;
  const s = inc ? 1 : -1, f = x => s * displayOf(ppath, x), w = s * want;
  const edge = strict => { // first raw whose display reaches (or passes) want
    let x = lo, y = hi;
    for (let k = 0; k < 20; k++) { const m = (x + y) / 2, v = f(m); if (!Number.isFinite(v)) return NaN; if (strict ? v > w : v >= w) y = m; else x = m; }
    return y;
  };
  const left = edge(false), right = edge(true);
  if (!Number.isFinite(left) || !Number.isFinite(right) || right <= left) return hit === null ? (a + b) / 2 : hit;
  const mid = (left + right) / 2;
  // A continuous display has a tiny step; the centre is then the old answer to within rounding.
  return displayOf(ppath, mid) === want ? mid : (hit === null ? (a + b) / 2 : hit);
}

function linkFor(path) {
 if(selected && selected.path===path && menuIds.length) return links.find(l=>l.path===path && l.paramIdx===selParam)||null;
 return links.find(l=>l.path===path)||null;
}
function representative(path){
 const a=links.filter(l=>l.path===path);
 return a.find(l=>l.note || l.missing) || a[0] || null;
}

function saveLinks(force) {
  const clean = links.map(l => ({
    path: l.path, devName: l.devName, trackName: l.trackName, paramIdx: l.paramIdx, fp:l.fp, customMs:l.customMs,customBeats:l.customBeats,period:l.period,
    paramName: l.paramName, mode: l.mode, cycle: l.cycle, rate: l.rate || null, origin: l.origin,
  }));
  const s = encodeURIComponent(JSON.stringify({ v: 3, preset, auto: autoOn ? 1 : 0, ignore, filter: filterMode, sort: sortMode, links: clean }));
  if (s === lastSaved && !force) return;
  lastSaved = s;
  outlet(OUT_STORE, s);
}

// ---------------------------------------------------------------- view model

function unitSym(l) { const u = MODES[l.mode].unit; return u === "ms" ? " ms" : u === "deg" ? "°" : "%"; }
function signed(v, l) { return (v < -0.05 ? "−" : v > 0.05 ? "+" : "±") + Math.abs(v).toFixed(1) + unitSym(l); }
function cycleText(l) {
  if (MODES[l.mode].unit === "ms") return "";
  if(l.customMs || l.customBeats) return l.customMs ? l.customMs+" ms" : l.customBeats+" beats";
  if (l.cycle !== CYCLE_AUTO) return CYCLE_LABELS[l.cycle];
  const b = l.cycleBeats;
  if (!(b > 0)) return "";
  const names = { 0.0625: "1/64", 0.125: "1/32", 0.25: "1/16", 0.5: "1/8", 1: "1/4", 2: "1/2" };
  if (names[b]) return names[b];
  if (Math.abs(b % barBeats) < 1e-9) return (b / barBeats) + (b === barBeats ? " bar" : " bars");
  return +b.toFixed(3) + " beats";
}

// ---- latency sources: which devices each latency pushes early
function needsFix(c) { return !ignoredIds[c.id] && c.synced && c.isOn && c.upstream > 0 && !(c.prof && c.prof.kind === "compensated" && !linkFor(c.path)); }
function earlyList() { return allCands.filter(needsFix); }
// synced devices this latency pushes early (ones that actually have a timing control to get wrong)
function pushedBy(srcId) {
  return earlyList().filter(c => c.src && c.src.indexOf(srcId) >= 0 &&
    (linkFor(c.path) || (c.prof && c.prof.kind !== "none")));
}
function isFixed(c) { const l=representative(c.path);return !!(isActive&&!otherFixer&&l&&!l.missing&&!l.note&&!(comparing&&comparing.l.path===c.path)); }

function sourceRowView(c, SR) {
  const hit = pushedBy(c.id);
  const fixed = hit.filter(isFixed).length;
  let st, txt;
  const nd = hit.length + " device" + (hit.length > 1 ? "s" : "");
  if (!hit.length) { st = "intime"; txt = "nothing synced after"; }
  else if (fixed === hit.length) { st = "fixed"; txt = nd + " · applied"; }
  else { st = "early"; txt = nd + " · " + (hit.length - fixed) + " not fixed"; }
  return { t: c.trackName, d: c.devName, ms: +(c.ownLatency / SR * 1000).toFixed(2), smp: c.ownLatency, st, txt,
           sel: !!(selected && selected.path === c.path), auto: false };
}

function sourceSideView(SR) {
  const total = rows.reduce((m, c) => m + c.ownLatency, 0);
  if (!selected) return { title: "", sub: "", primary: "",
    text: rows.length ? rows.length + " device" + (rows.length > 1 ? "s" : "") + " add latency. Click one to see which synced devices it pushes early."
                      : "Nothing in this Set adds latency." };
  const c = rows.find(x => x.path === selected.path);
  if (!c) return { title: selected.devName, sub: selected.trackName, text: "This device is gone.", primary: "" };
  const hit = pushedBy(c.id);
  const ms = fmtMs(c.ownLatency / SR * 1000);
  let text = "Adds " + ms + " (" + c.ownLatency + " samples). ";
  if (!hit.length) text += "Nothing tempo-synced is after it, so it causes no timing problem.";
  else text += "Pushes early: " + hit.map(x => x.devName + (isFixed(x) ? " ✓" : "")).join(", ") + ". A low-latency mode or freezing this track would shrink that.";
  return { title: c.devName, sub: (links.filter(l=>l.path===c.path).length||0)+" linked · "+c.trackName, text, primary: "", show: true };
}

// what whole steps leave over, for the note beside a correction
const restText = l => Math.abs(l.rest).toFixed(1) + " ms " + (l.rest > 0 ? "late" : "early");
function rowView(c, SR) {
  const ms = c.upstream / SR * 1000;
  const l = representative(c.path);
  let st, txt, rest = "";
  if(ignoredIds[c.id]&&!l){st="off";txt="ignored";}
  else if (!c.isOn) { st = "off"; txt = "device is off"; }
  else if(c.routeIssue){st="warn";txt=c.routeIssue;}
  else if(l && (!isActive||otherFixer||comparing&&comparing.l.path===c.path)){st="off";txt="paused";}
  else if (l && l.missing) { st = "warn"; txt = "linked device not found"; }
  else if (l && l.note === "mapped to a macro") { st = "warn"; txt = l.paramName + " is mapped to a macro"; }
  else if (l && l.note === "limit") { st = "warn"; txt = "over " + MOD_SLOTS + " links"; }
  else if (l && l.note === "free") { st = "free"; txt = "free-running"; }
  else if (l && l.note === "cycle?") { st = "warn"; txt = "set the cycle length"; }
  else if(l && l.note){st="warn";txt=l.note;}
  else if (l && l.warn && c.upstream > 0) { st = "warn"; txt = signed(l.lastDelta || 0, l) + " · rate automated"; }
  else if (l && l.rest && c.upstream > 0) { st = "fixed"; txt = l.paramName; rest = restText(l); }
  else if (l) { st = c.upstream > 0 ? "fixed" : "intime"; txt = c.upstream > 0 ? l.paramName + " " + signed(l.lastDelta || 0, l) : "in time · linked"; }
  else if (c.upstream <= 0) { st = "intime"; txt = "in time"; }
  else if (c.prof && c.prof.kind === "compensated") { st = "intime"; txt = "in time · aligned by Live"; }
  else if (c.suggest) { st = "suggest"; txt = "try " + c.suggest.phaseName + "?"; }
  else if (c.prof && c.prof.kind === "known") { st = "early"; txt = autoOn ? "not linked" : "auto-link is off"; }
  else if (c.syncWhy && c.prof && c.prof.kind !== "guess") { st = "nofix"; txt = "synced · no offset control"; }
  else if (c.synced) { st = "nofix"; txt = "no timing control found"; }
  else { st = "nofix"; txt = "—"; }
  return { t: c.trackName, d: c.devName, ms: +ms.toFixed(2), smp: c.upstream, st, txt, rest,
           sel: !!(selected && selected.path === c.path), auto: !!(l && l.origin === "auto"), nw: newAt[c.id] ? 1 : 0 };
}

// the devices whose latency puts this one early, by name
function aheadNames(c) {
  const seen = [];
  (c.src || []).forEach(id => {
    const d = allOrder.find(x => x.id === id);
    const nm = d ? d.devName.split(" › ").pop() : "";
    if (nm && seen.indexOf(nm) < 0) seen.push(nm);
  });
  return seen.length ? seen.join(", ") : "unknown";
}

function sideView(SR) {
  if (otherFixer) return { title: "", sub: "", text: "Another PDC Fixer or PDC Helper is already correcting this Set (" + otherFixer + "). This one is standing by, so corrections aren't applied twice.", primary: "" };
  if (test) return testView();
  if (!selected) return { title: "", sub: "", text: flash || "Click a device in the list to get its controls: Link, Hold: bypass, Show in Live.", primary: "", legend: !flash };
  const c = allCands.find(x => x.path === selected.path);
  if (!c) return { title: selected.devName, sub: selected.trackName, text: "This device is gone.", primary: "" };
  const l = linkFor(c.path);
  const ms = fmtMs(c.upstream / SR * 1000);
  let text, note = "", primary = "Link";
  if (l) {
    primary = "Unlink";
    const how = l.origin === "auto" ? "Auto-linked" : l.origin === "accepted" ? "Linked (tried by ear)" : "Linked";
    const cyc = cycleText(l);
    if (l.note === "free") text = how + " to " + l.paramName + ". Its LFO is free-running, not synced, so there's nothing to line up.";
    else if (l.note === "cycle?") text = how + " to " + l.paramName + ", but the cycle length can't be read from the device. Choose it below.";
    else if (l.note === "off") text = "The device is off. " + how + " to " + l.paramName + ".";
    else if (l.note === "limit") text = "PDC Helper can correct up to " + MOD_SLOTS + " devices at once. Unlink one you don't need.";
    else if (l.warn === RATE_AUTO && !l.note) text = "The LFO rate is automated. " + signed(l.lastDelta || 0, l) + " fits the last rate read; other rates can be off. Check by ear.";
    else if (!l.note && l.rest && c.upstream > 0) { text = how + " to " + l.paramName + ", " + signed(l.lastDelta || 0, l) + " for " + ms + "."; note = "Nearest step, " + restText(l) + ": as close as this knob gets."; }
    else if (l.note) text = l.paramName+" · "+l.note+" · requested "+ms;
    else text = how + " to " + l.paramName + (cyc ? " · " + cyc + (l.cycle === CYCLE_AUTO ? " cycle from the device" : " cycle") : "") +
      ". " + (c.upstream > 0 ? "Modulating " + signed(l.lastDelta || 0, l) + " to cancel " + ms + "." : "Nothing with latency is ahead of it.");
  } else if (c.suggest) {
    // A guess can be wrong: some "phase" knobs only spread left and right. Say how to check first.
    primary = "Link it";
    text = "Possible fix, not confirmed. Play, hold the try button, and link it only if the pulse lands in time.";
  } else if (c.upstream > 0 && c.prof && c.prof.kind === "compensated") {
    text = "In time. " + ms + " of latency is ahead of it, but Live already lines up its modulators' output with the audio, so it needs no correction.";
  } else if (c.upstream > 0 && c.prof && c.prof.kind === "known" && c.prof.phaseIdx >= 0) {
    // one of Live's own devices that you unlinked: AUTO-LINK leaves it alone until you link it again
    text = ms + " early, not linked. Press Link to correct it with " + c.prof.phaseName + ". Latency ahead: " + aheadNames(c) + ".";
  } else if (c.upstream > 0 && c.syncWhy && c.prof && c.prof.kind !== "guess") {
    text = ms + " early (" + c.syncWhy + "), no offset knob to correct it. Latency ahead: " + aheadNames(c) + ".";
  } else if (c.upstream > 0) {
    text = "Runs " + ms + " early" + (c.prof && c.prof.why ? "; " + c.prof.why : "") +
      ". Choose a phase or offset parameter below and Link, or move the device earlier.";
  } else text = "In time: nothing with latency is ahead of it.";
  if(ignoredIds[c.id]&&!l)text="Ignored · "+ms+" upstream. Link "+(c.prof&&c.prof.phaseName||"a knob")+" or choose Enable.";
  if(c.routeIssue)text=c.routeIssue+" · check routing.";
  if(l && MODES[l.mode].unit!=="ms" && !l.note && !l.warn && l.lastDelta && l.plan && Math.abs(l.plan.mod)>0.5&&(!note||l.automated))text="Large phase shift · check automation near wrap."+(note?"":" "+text);
  if (flash) { text = flash; note = ""; }
  // Compare: hold to hear it without its correction, or to try the chosen knob before linking
  let cmp = "";
  if (isActive && !otherFixer && c.isOn && c.upstream > 0) {
    if (l && !l.missing && !l.note) cmp = "Hold: bypass";
    else if (!l && selParam >= 0 && !(c.prof && c.prof.kind === "compensated")) cmp = "Hold: try";
  }
  if (comparing && comparing.l.path === c.path) note = "";
  if (comparing && comparing.l.path === c.path)
    text = comparing.temp ? "Trying " + (c.suggest && selParam === c.suggest.phaseIdx ? c.suggest.phaseName : "the chosen knob") + " while held. Does the wobble land on the beat now?"
                          : "Correction off while held. Let go to put it back.";
  return { title: c.devName, sub: (links.filter(l=>l.path===c.path).length||0)+" linked · "+c.trackName, text, note, primary, show: true, canTest: canTest(c), cmp, cmpOn: !!(comparing && comparing.l.path === c.path) };
}

const HELP = [
  {title:"About the numbers",text:"Early by is worked out from the latency Live reports, and applied means a correction was sent. Test this measures it, or check by ear. Select a different parameter and Link to add a second correction. Options > Next link cycles through targets."},
  {title:"Options",text:"Pick rate, then choose a division parameter. For custom timing enter a number beside Options, then Set beats or Set ms. Set period defines a full turn in knob units. Save profile remembers one link in this Set."},
  { title: "Why \"early\"?",
    text: "A plug-in with latency makes the audio late. Live delays the other tracks so the audio lines up, but a synced LFO after the plug-in follows Live's clock, not the late audio, so its pattern runs ahead of the beat by the latency. PDC Helper moves it back." },
  { title: "Views (menu above the list)",
    text: "Needs attention: what you can act on. Early only: synced and behind latency. Synced FX: all tempo-synced devices. Linked: saved targets. Track: the last track you selected. Latency sources: what adds the latency." },
  { title: "Using it",
    text: "Click a row for details; double-click shows it in Live. Hold Bypass to hear a device without its correction, or Try to hear a knob before linking it. Test this measures a device with test noise, before and after its correction. ↻ re-reads the whole Set." },
];
function trackNameOf(id) {
  if (!id) return "";
  const c = allOrder.find(x => x.trackId === id);
  if (c) return c.trackName;
  const a = lapi(id);
  try { return str((apiCalls++,a.get("name"))); } catch (e) { return ""; } finally { release(a); }
}
function helpView() {
  const h = HELP[helpPage - 1];
  return { title: h.title, sub: "Help " + helpPage + " of " + HELP.length, text: h.text, primary: "", help: helpPage, helpN: HELP.length };
}

function render() {
  if (!initialized) return;
  const SR = sampleRate || 48000;
  const early = allCands.filter(needsFix);
  const fixed = early.filter(isFixed).length;
  const sugg = early.filter(c => c.suggest && !representative(c.path)).length;
  const fixable = early.filter(c => representative(c.path) || c.suggest || (c.prof && c.prof.kind === "known")).length;
  const maxMs = early.reduce((m, c) => Math.max(m, c.upstream / SR * 1000), 0);
  const model = {
    rows: rows.map(c => filterMode === 3 ? sourceRowView(c, SR) : rowView(c, SR)), active: isActive && !otherFixer, standby: !!otherFixer, auto: autoOn, filter: filterMode,
    reads:scanReads,wall:scanWall,peakTick,changed:dirtyCount,
    sr: Math.round(SR), bpm: +tempo.toFixed(2), scan: scanMs, scanPeak: Math.round(scanPeak), slices: scanSlices, slice: sliceLongest, devs: allOrder.length,
    scanning: !snap || snapBad, progress, err: scanErr, slow: slowStep.ms + " ms at " + slowStep.where,
    early: early.length, fixable, fixed, sugg, open: fixable - fixed - sugg, max: +maxMs.toFixed(2),
    side: helpPage ? helpView() : filterMode === 3 && !otherFixer ? sourceSideView(SR) : sideView(SR),
    counts, sort: sortMode, attn: counts[F_ATTN] || 0, notice: notice ? notice.text : "", noticeGood: !!(notice && notice.good),
    trackSel: !!selTrackId, trackName: trackNameOf(selTrackId),
  };
  // Rows go to the panel one message each, then the rest: one message holding hundreds of rows
  // (big Sets) is more than Max passes on, and the panel would never update.
  const rowsJ = model.rows.map(r => encodeURIComponent(JSON.stringify(r)));
  model.rows = null; model.nrows = rowsJ.length;
  const head = encodeURIComponent(JSON.stringify(model));
  const key = head + "|" + rowsJ.join("|");
  if (key === lastView) return;
  lastView = key;
  for (let i = 0; i < rowsJ.length; i++) if (rowsJ[i] !== sentRows[i]) outlet(OUT_VIEW, ["row", i, rowsJ[i]]);
  sentRows = rowsJ;
  outlet(OUT_VIEW, ["model", head]);
  const show = filterMode !== 3 && !helpPage && !test && !otherFixer && !!(selected && allCands.some(x => x.path === selected.path));
  if (show !== menusShown) {
    menusShown = show;
    ["pmenu", "mode", "cycle","options","amount"].forEach(v => outlet(OUT_PATCHER, ["script", show ? "show" : "hide", v]));
  }
}

// ---------------------------------------------------------------- Test this (measuring with two PDC Probes)
// Three readings, each made of test noise sent by one probe and recorded by the other:
//   ref  Play right before the effect, correction off: where in the beat its movement lands
//   on   the same with the correction on: how far the correction really moves it
//   lag  Play at the front of the track: how late the audio really gets to the effect
// An effect only has Live's clock to go by, so it runs early by that delay, less what the correction moves
// it. Reading the movement with nothing in between keeps other synced effects on the track out of it.
// With the user's OK, PDC Helper loads two probes next to the effect and deletes them again afterwards, also
// when a reading fails. Probes that are already in the Set are used instead, and moved back when it's done.
let probes = {};            // device ids of the PDC Probes that answered
let test = null;            // { step: ask|ref|on|lag|done, cid, ... }
let hold = "";              // id of the device whose corrections are off for a reading
let sweepsDone = 0;
const testBusy = () => !!test && test.step !== "ask" && test.step !== "done";
const TOL_MS = 0.5;
const probeCmd = (...a) => messnamed("pdcprobe_cmd", ...a);
const probesHere = () => allOrder.filter(c => probes[c.id]);

function probe(what, id, data) {
  id = String(id);
  if (what === "here") { if (!probes[id]) { probes[id] = 1; guard("test", () => arrived(id)); rescanSoon(); } return; }
  if (what !== "result" || !testBusy() || test.step === "clean" || !test.sent || id !== test.listen) return;
  let r; try { r = JSON.parse(decodeURIComponent(String(data))); } catch (e) { r = { err: "The probe's answer couldn't be read." }; }
  safely(() => gotReading(r));
}

function canTest(c) {
  if (!c || !c.isOn || !c.synced || !(c.upstream > 0) || c.routeIssue || !isActive || otherFixer) return false;
  if (c.prof && c.prof.kind === "compensated") return false;
  const l = linkFor(c.path);
  return !(l && l.note && !/^partial/.test(l.note));
}

const typeOf = id => num((apiCalls++, apiFor(id).get("type")));      // 1 instrument, 2 audio effect, 4 MIDI effect
const devicesIn = cont => idsOf(apiFor(cont), "devices");
// where the probes go for this device: { cont, before } around the effect, { front, after } at the start of its audio,
// and for an effect in a rack { front, guard } after that rack, where a third probe stops noise from its other chains
function planTest(c) {
  const levels = [], re = / devices (\d+)/g;
  let m; while ((m = re.exec(c.path))) levels.push([c.path.slice(0, m.index), Number(m[1])]);
  let p = null; const conts = [];
  for (let k = 0; k < levels.length; k++) {
    const cont = String(find(levels[k][0]).id), raw = devicesIn(cont), here = raw[levels[k][1]], last = k === levels.length - 1;
    const ids = raw.filter(id => !probes[id]), at = ids.indexOf(here);
    if (at < 0 || last && here !== c.id) return { err: "The Set changed. Try again." };
    if (last && typeOf(here) !== 2) return { err: "The probes can only test audio effects." };
    if (!p && (last || typeOf(here) === 2)) {          // inside an instrument rack, audio only starts in the chain
      let s = at; while (s > 0 && typeOf(ids[s - 1]) === 2) s--;
      p = { front: cont, after: s ? ids[s - 1] : "", first: ids[s], guard: last ? "" : here };
    }
    conts.push(cont);
    if (last) { p.cont = cont; p.before = at ? ids[at - 1] : ""; }
  }
  p.conts = conts;
  // what goes quiet: everything after the Play probe up to the next place other sound joins in
  p.quiet = p.front !== conts[0] ? "that chain is" : /^live_set master_track/.test(c.path) ? "the whole Set is" : "the track is";
  const first = allOrder.find(x => x.id === p.first);
  p.outside = first ? first.upstream : 0;               // latency from before the Play probe: not in the readings
  if (c.upstream - p.outside <= 0) return { err: "Its latency comes from an instrument or another track, and the probes can only measure latency from effects ahead of it on its own track." };
  return p;
}

// put a device right after another one ("" = first) and check that it landed there
function placeAfter(dev, cont, anchor) {
  const ok = ids => ids.indexOf(dev) >= 0 && ids.indexOf(dev) === (anchor ? ids.indexOf(anchor) + 1 : 0);
  const ids = devicesIn(cont);
  if (anchor && ids.indexOf(anchor) < 0) return false;
  if (ok(ids)) return true;
  const rest = ids.filter(x => x !== dev), want = anchor ? rest.indexOf(anchor) + 1 : 0;
  for (const pos of [want, want + 1, want - 1]) {
    if (pos < 0) continue;
    apiCalls++; apiFor(songId).call("move_device", "id " + dev, "id " + cont, pos);
    if (ok(devicesIn(cont))) return true;
  }
  return false;
}
// Live selects whatever it moves, which would take PDC Helper's own panel off the screen in the middle of a
// test. Whatever was selected before a move is selected again right after it.
function viewNow() {
  L.path = "live_set view selected_track"; const track = String(L.id);
  L.path = "live_set view selected_track view selected_device"; return { track, dev: String(L.id) };
}
function viewBack(was) {
  try {
    const now = was && viewNow(), real = id => id && id !== "0";
    if (!now || now.track === was.track && now.dev === was.dev) return;
    L.path = "live_set view";
    if (real(was.track)) { apiCalls++; L.set("selected_track", "id", lomId(was.track)); }
    if (real(was.dev)) { apiCalls++; L.call("select_device", "id", lomId(was.dev)); }
  } catch (e) {}
}
function keepView(fn) {
  let was = null;
  try { was = viewNow(); } catch (e) {}
  try { return fn(); } finally { viewBack(was); }
}
function homeOf(c) {
  const m = /^(.*) devices (\d+)$/.exec(c.path), cont = String(find(m[1]).id), ids = devicesIn(cont), at = ids.indexOf(c.id);
  return { dev: c.id, cont, at, anchor: at > 0 ? ids[at - 1] : "", track: c.trackName };
}
function probesHome() {
  let all = true;
  test.homes.slice().sort((a, b) => a.at - b.at).forEach(h => {
    let ok = false;
    try {
      ok = placeAfter(h.dev, h.cont, h.anchor);
      if (!ok) { const n = devicesIn(h.cont).filter(x => x !== h.dev).length; apiCalls++; apiFor(songId).call("move_device", "id " + h.dev, "id " + h.cont, Math.min(h.at, n)); ok = devicesIn(h.cont).indexOf(h.dev) >= 0; }
    } catch (e) {}
    all = all && ok;
  });
  return all;
}

// ---- loading and deleting probes
// Live doesn't let a device insert a Max device, but it does load one onto the selected track when its file is
// opened. The probe travels inside PDC Helper (the build puts it here) and is written next to it when first needed.
let PROBE_B64 = "";
const PROBE_FILE = "PDC Probe.amxd";      // the build adds the version
let strays = [];            // probes that turned up after their test was given up
let loading = null;         // { need, got, conts, known, was } from opening the file until the probes answer
function myFolder() {
  try { const p = String(patcher.filepath || ""), i = p.lastIndexOf("/"); return i > 0 ? p.slice(0, i + 1) : ""; } catch (e) { return ""; }
}
const canLoad = () => !!PROBE_B64 && !!myFolder();
function unbase64(s) {
  const abc = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/", out = [];
  let bits = 0, n = 0;
  for (let i = 0; i < s.length; i++) {
    const v = abc.indexOf(s[i]); if (v < 0) continue;
    bits = (bits << 6 | v) & 0xffffff; n += 6;
    if (n >= 8) { n -= 8; out.push(bits >> n & 255); }
  }
  return out;
}
function probeFile() {
  const path = myFolder() + PROBE_FILE, bytes = unbase64(PROBE_B64);
  let f = new File(path, "read");
  const there = f.isopen && f.eof === bytes.length; f.close();
  if (there) return path;
  f = new File(path, "write");
  if (!f.isopen) return "";
  for (let i = 0; i < bytes.length; i += 1024) f.writebytes(bytes.slice(i, i + 1024));
  f.eof = f.position; f.close();
  return path;
}
// Max writes "Disk:/folder/file" on a Mac and "C:/folder/file" on Windows
function fileUrl(p) {
  const mac = /^([^/:]+):(\/.*)$/.exec(p);
  const full = mac && mac[1].length > 1 ? "/Volumes/" + mac[1] + mac[2] : p[0] === "/" ? p : "/" + p;
  return "file://" + encodeURI(full).replace(/#/g, "%23").replace(/\?/g, "%3F");
}
function loadProbes(c, need) {
  const file = probeFile();
  if (!file) return false;
  const conts = [String(c.trackId)].concat(test.plan.conts);
  loading = { need, got: [], conts, known: conts.flatMap(devicesIn), was: null, until: Date.now() + 25000 };
  try { loading.was = viewNow(); } catch (e) {}
  L.path = "live_set view";
  apiCalls += 2; L.set("selected_track", "id", lomId(c.trackId)); L.call("select_device", "id", lomId(c.id));
  for (let i = 0; i < need; i++) messnamed("max", "launchbrowser", fileUrl(file));
  return true;
}
const parentOf = id => { const v = [].concat((apiCalls++, apiFor(id).get("canonical_parent"))); return String(v[v.length - 1]); };
// a probe has just turned up: is it one we're waiting for? Never take one the user put there
function arrived(id) {
  if (loading && Date.now() > loading.until) loading = null;         // given up on: from now on it's the user's own
  if (!loading || loading.known.indexOf(id) >= 0 || loading.conts.indexOf(parentOf(id)) < 0) return;
  const now = loading;
  now.got.push(id);
  if (now.got.length >= now.need) loading = null;
  // the next tick carries on from here: the probe is still in the middle of loading
  if (test && test.step === "load") test.loaded.push(id); else strays.push(id);
  if (!loading && test && test.step === "load") test.was = now.was;
}
function removeProbe(id) {
  try {
    const cont = parentOf(id), at = devicesIn(cont).indexOf(id);
    if (at >= 0) { apiCalls++; apiFor(cont).call("delete_device", at); }
    if (devicesIn(cont).indexOf(id) >= 0) return false;
    delete probes[id];
    return true;
  } catch (e) { return false; }
}
const removeLoaded = () => test.loaded.map(removeProbe).every(Boolean);

const testCand = () => test && allCands.find(c => c.id === test.cid);
function uitest(what) {
  guard("test", () => {
    what = String(what);
    if (what === "ask") {
      if (testBusy()) return;
      const c = selected && allCands.find(x => x.id === selected.id);
      if (!canTest(c)) return;
      endCompare(); flash = "";
      test = { step: "ask", cid: c.id, plan: planTest(c) };
      probeCmd("hello");
    } else if (what === "go" && test && test.step === "ask") safely(startTest);
    else if (what === "stop" && test && test.step === "load") test.quit = true;      // they're on their way: stop when they land
    else if (what === "stop" && testBusy() && test.step !== "clean") endTest({ text: "Test stopped." });
    else if (what === "link" && test && test.step === "done" && test.canLink) { test = null; doLink("accepted"); }
    else if (what === "close" && !testBusy()) test = null;
    lastView = ""; render();
  });
}
// two, and a third for an effect in a rack. Without a way to load it, two will do, but then some noise can get out
const probesFor = plan => plan.guard && (canLoad() || probesHere().length > 2) ? 3 : 2;
function startTest() {
  const c = testCand(), S = apiFor(songId);
  if (!c || !canTest(c) || !selected || selected.id !== c.id) { test = null; return; }
  const no = why => { test.why = why; };
  if (probesHere().length < 2 && !canLoad()) return;
  if (!num((apiCalls++, S.get("is_playing")))) return no("Press play in Live first.");
  if (num((apiCalls++, S.get("record_mode"))) || num((apiCalls++, S.get("session_record")))) return no("Live is recording. Stop recording first.");
  if (num((apiCalls++, apiFor(c.trackId).get("is_frozen")))) return no("Unfreeze the track first.");
  const plan = planTest(c);
  if (plan.err) { test.plan = plan; return; }
  const need = probesFor(plan), pr = probesHere().slice(0, need);
  Object.assign(test, { plan, mine: pr.map(x => x.id), homes: pr.map(homeOf), loaded: [], quit: false, res: {},
    aheadMs: (c.upstream - plan.outside) / snap.SR * 1000, outsideMs: plan.outside / snap.SR * 1000, linked: !!linkFor(c.path), param: selParam });
  // before moving anything: afterwards the last sweep's paths are out of date until a new one is done
  hold = c.id; refresh();
  if (pr.length >= need) return placeProbes();
  test.step = "load"; test.until = Date.now() + 15000;
  if (!loadProbes(c, need - pr.length)) return endTest({ text: "PDC Helper couldn't write its probe file next to itself. Move PDC Helper to your User Library and try again." });
  dlog("test step load");
}
function placeProbes() {
  const plan = test.plan, c = { id: test.cid };
  [test.play, test.listen, test.guard] = test.mine.concat(test.loaded);
  if (!keepView(() => (!test.guard || placeAfter(test.guard, plan.front, plan.guard)) && placeAfter(test.listen, plan.cont, c.id) && placeAfter(test.play, plan.cont, plan.before))) return endTest({ text: "Live wouldn't move the probes there." });
  toStep("ref", true);
}
// wait for Live to settle (and, after a move, for a complete new sweep), then read
function toStep(step, moved) {
  test.step = step; test.sent = false; test.mark = moved ? sweepsDone : -1; test.after = Date.now() + 900; test.until = Date.now() + 60000;
  if (moved) rescanSoon();
  dlog("test step " + step);
  lastView = ""; render();
}
// whatever goes wrong during a test, it ends: the probes go and the correction comes back
function safely(fn) {
  try { fn(); } catch (e) {
    post("PDC Helper test error: " + e + "\n");
    if (test && test.step !== "done") endTest({ text: "Something went wrong, so the test was stopped (" + e + ")." });
  }
}
function testTick() { safely(testStep); }
function testStep() {
  if (strays.length) { const s = strays; strays = []; keepView(() => s.forEach(removeProbe)); }
  if (!testBusy()) return;
  const now = Date.now();
  if (test.step === "clean") { if (now >= test.until) finishTest(test.v); return; }
  if (!isActive || otherFixer) return endTest({ text: "Test stopped: PDC Helper was switched off." });
  if (test.step !== "load" && snap && sweepsDone > test.mark && !testCand()) return endTest({ text: "Test stopped: the device is gone." });
  if (test.step === "load") {
    if (!loading) {
      viewBack(test.was);
      if (test.quit) return endTest({ text: "Test stopped." });
      return placeProbes();
    }
    if (now > test.until) { if (loading) viewBack(loading.was); endTest({ text: "The probes didn't load here. If they opened in another version of Live, delete them there. You can also drag \"" + PROBE_FILE + "\" (it's next to PDC Helper) onto a spare track twice, then try again." }); }
    return;
  }
  if (now > test.until) return endTest({ text: test.sent ? "The probe didn't answer. Test stopped." : "The Set took too long to read. Test stopped." });
  if (test.sent || now < test.after || sweepsDone <= test.mark) return;
  test.sent = true; test.until = now + 25000;
  hushProbes();
  probeCmd("measure", lomId(test.listen), encodeURIComponent(JSON.stringify({ play: test.play, want: test.step === "on" ? test.res.ref : null, lag: test.step === "lag" ? 1 : 0 })));
}
function gotReading(r) {
  dlog("test reading " + test.step + " " + JSON.stringify(r));
  if (r.err && test.step === "lag") r = { delayMs: null };      // e.g. a fully wet reverb in between: go by what Live reports
  if (r.err) return endTest({ text: "Couldn't measure it. " + r.err });
  test.res[test.step] = r;
  if (test.step === "lag") return endTest(verdict());
  const c = testCand();
  if (!c) return endTest({ text: "Test stopped: the device is gone." });
  if (test.step === "ref") {
    hold = "";
    if (test.linked) { refresh(); return toStep("on", false); }
    const l = selParam >= 0 ? trialLink(c) : null;
    if (l) {
      comparing = { l, temp: true }; compareSince = Date.now(); applyLink(l);
      if (!l.note || /^partial/.test(l.note)) return toStep("on", false);
    }
  }
  hold = ""; endCompare(); refresh();
  if (!keepView(() => placeAfter(test.play, test.plan.front, test.plan.after))) return endTest({ text: "Live wouldn't move the probe to the front of the track." });
  toStep("lag", true);
}
// what the readings say, in words
function verdict() {
  const { ref, on: r, lag } = test.res, given = lag.delayMs === null, off = (given ? test.aheadMs : lag.delayMs - ref.delayMs) + test.outsideMs;
  // r.early is how much earlier the movement got than in the reference: a correction makes it negative
  const turn = r ? r.period * r.beatMs : 1, on = r ? (off + r.early) - turn * Math.round((off + r.early) / turn) : null;
  const way = v => Math.abs(v).toFixed(1) + " ms " + (v > 0 ? "early" : "late"), fine = v => Math.abs(v) < TOL_MS;
  const rough = [ref, r].some(x => x && (x.spreadMs === null || x.spreadMs > 1)) ? " The readings varied, so take this as a rough result." : given ? " (Going by the latency Live reports.)" : "";
  const l = test.linked;
  let text, good = false, canLink = false;
  if (on === null) { good = fine(off); text = good ? "In time already (" + Math.abs(off).toFixed(1) + " ms off). Nothing to fix." : "Confirmed: it runs " + way(off) + ", and there's no knob here to correct it with."; }
  else if (fine(off) && !fine(on)) text = "There's no real latency ahead of it. " + (l ? "The correction makes it " + way(on) + ", so unlink it." : "This knob would make it " + way(on) + ". Don't link it.");
  else if (fine(off)) { good = true; text = "In time already, with or without the correction."; }
  else if (fine(on)) { good = true; canLink = !l; text = (l ? "The correction works. " : "This knob fixes it. ") + "Without it: " + way(off) + ". With it: in time (" + Math.abs(on).toFixed(1) + " ms off)."; }
  else if (Math.abs(on) < Math.abs(off) / 2) { good = true; canLink = !l; text = "Better, but not exact. Without the correction: " + way(off) + ". With it: " + way(on) + "."; }
  else text = (l ? "The correction doesn't fix it. " : "This knob doesn't fix it. ") + "Without it: " + way(off) + ". With it: " + way(on) + ".";
  return { text: text + rough, good, canLink, off, on };
}
function endTest(v) {
  if (!test) return;
  dlog("test end " + JSON.stringify(v));
  hold = ""; endCompare();
  if (!test.play || test.step === "clean") return finishTest(v);
  quiet();
  Object.assign(test, { step: "clean", v, until: Date.now() + 2000 });
  rescanSoon(); lastView = ""; render();
}
// Noise can still be on its way through a plug-in or a reverb when it stops. The probes that keep it in stay
// silent, and in place, until that has died away.
function hushProbes() { [test.listen, test.guard].forEach(id => { if (id) probeCmd("hush", lomId(id)); }); }
function quiet() { [test.play, test.listen, test.guard].forEach(id => { if (id) probeCmd("stop", lomId(id)); }); }
function finishTest(v) {
  if (test.homes) keepView(() => {
    if (!probesHome()) v.text += " The probes couldn't be moved back: please move them yourself.";
    if (!removeLoaded()) v.text += " A probe couldn't be removed: please delete it yourself.";
  });
  Object.assign(test, { step: "done", text: v.text, good: !!v.good, canLink: !!v.canLink });
  rescanSoon(); lastView = ""; render();   // the new sweep puts the corrections back
}
function testView() {
  const c = testCand(), name = c ? c.devName : "Test", track = c ? c.trackName : "";
  const v = { title: name, sub: "Test · " + track, primary: "", test: test.step, text: "" };
  if (test.step === "ask") {
    const n = probesHere().length;
    v.ready = false;
    if (test.plan.err) v.text = test.plan.err;
    else if (n < 2 && !canLoad()) v.text = "This needs two PDC Probe devices in the Set. Add " + (n ? "one more" : "two") + " to any spare track. They stay silent there until you run a test.";
    else {
      v.ready = true;
      const need = probesFor(test.plan), leak = test.plan.guard && need < 3;
      v.text = (test.why ? test.why + " " : "") + "Send test noise through " + track + " for about 30 seconds? " +
        (leak ? "It's mostly silent meanwhile, but you may hear noise from the rack's other chains." : "You won't hear it: " + test.plan.quiet + " silent meanwhile.") + " Don't edit or record. " +
        (n < need ? "PDC Helper adds the PDC Probes it needs and removes them again." : "Your PDC Probes are moved there and back.");
      v.warn = !!test.why;
    }
  } else if (test.step === "done") { v.text = test.text + (test.canLink ? " Click Link it to keep the correction." : test.good && test.linked ? " It's linked, so you're done." : ""); v.good = test.good; v.canLink = test.canLink; }
  else if (test.step === "load") v.text = "Adding the PDC Probes…";
  else if (test.step === "clean") v.text = "Finishing up…";
  else {
    const n = test.linked || test.param >= 0 ? 3 : 2;
    v.text = "Step " + { ref: 1, on: 2, lag: n }[test.step] + " of " + n + ": " +
      { ref: "reading the effect without its correction.", on: "reading it with the correction.", lag: "measuring the real latency ahead of it." }[test.step] +
      " Just let it play. The result shows here in about " + { ref: 30, on: 20, lag: 10 }[test.step] + " seconds.";
  }
  return v;
}

// ---------------------------------------------------------------- helpers

function guard(what, fn) {
  try { fn(); }
  catch (e) { flash = "Error (" + what + "): " + e; post("PDC Helper error (" + what + "): " + e + "\n"); lastView = ""; render(); }
}
function safeCount(path, child) {
  L.path = path;
  if (Number(L.id) === 0) return 0;
  try { return (apiCalls++,L.getcount(child)) || 0; } catch (e) { return 0; }
}
function str(v) { return Array.isArray(v) ? v.join(" ") : String(v); }
function num(v) { const n = Number(Array.isArray(v) ? v[0] : v); return isNaN(n) ? 0 : n; }
function clampInt(v, a, b) { return Math.max(a, Math.min(b, Math.round(Number(v)) || 0)); }
function fmtMs(ms) { return (ms < 10 ? ms.toFixed(2) : ms.toFixed(1)) + " ms"; }
function routingName(v) {
  // Live 12 wraps the route in an object named for the queried property.
  try {
    const data = Array.isArray(v) ? str(v) : v;
    const obj = typeof data === "string" ? JSON.parse(data) : data;
    if (obj && typeof obj.display_name === "string") return obj.display_name;
    for (const key of Object.keys(obj || {})) {
      const route = obj[key];
      if (route && typeof route.display_name === "string") return route.display_name;
    }
  } catch (e) {}
  return "";
}
