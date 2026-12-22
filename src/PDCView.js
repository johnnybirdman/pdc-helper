const VERSION = "0.5.0";
const DIAG = false;
// PDC Helper — panel (v8ui). Draws the device list and the side panel from the
// model PDCFixer.js sends ("model <uri-encoded JSON>") and sends clicks back:
// uiselect i (-1 = none), uishow i, uiauto, uifilter n, uisort, uihelp [n],
// uitest ask|go|stop|link|close, compare 1|0 (a hold), cmd link|unlink|rescan|show.
// The three menus in the side panel are umenu objects placed over this view.

mgraphics.init();
mgraphics.relative_coords = 0;
mgraphics.autofill = 0;

inlets = 1;
outlets = 1;

const FONT = "Ableton Sans Medium";
const FONT_B = "Ableton Sans Bold";
const C = {
  bg: [0.118, 0.118, 0.122, 1], list: [0.086, 0.086, 0.09, 1], head: [0.14, 0.14, 0.145, 1],
  line: [0.22, 0.22, 0.23, 1], text: [0.88, 0.88, 0.88, 1], dim: [0.55, 0.55, 0.57, 1],
  faint: [0.36, 0.36, 0.38, 1], sel: [0.17, 0.22, 0.29, 1], hover: [0.13, 0.13, 0.14, 1],
  amber: [1.0, 0.69, 0.23, 1], green: [0.36, 0.82, 0.52, 1], blue: [0.42, 0.7, 1.0, 1],
  red: [1.0, 0.42, 0.38, 1], btn: [0.24, 0.24, 0.25, 1], btnHi: [0.3, 0.3, 0.32, 1],
  track: [0.2, 0.2, 0.21, 1], purple: [0.82, 0.6, 1.0, 1],
};
const ST = { fixed: C.green, intime: C.faint, suggest: C.blue, early: C.amber, nofix: C.faint,
             warn: C.red, free: C.faint, off: C.faint };

const LIST_W = 456, SIDE_X = 466, HEAD_H = 17, ROW_H = 15;
let M = null, scroll = 0, hover = -1, hits = [], dragY = null, dragScroll = 0, pressed = "";
let menuOpen = false, holding = false;
// the view menu, in the order it lists them (numbers are PDCFixer.js's views)
const VIEWS = [[4, "Needs attention"], [1, "Early only"], [0, "Synced FX"], [5, "Linked"],
               [6, "Last track"], [2, "All devices"], [3, "Latency sources"]];
const viewName = f => f === 6 ? (M && M.trackName ? "Track: " + M.trackName : "Last track") : (VIEWS.find(v => v[0] === f) || [0, "Synced FX"])[1];

let ROWS = [];
function row(i, s) {
  try { ROWS[i] = JSON.parse(decodeURIComponent(String(s))); } catch (e) {}
}
function model(s) {
  try { M = JSON.parse(decodeURIComponent(String(s))); } catch (e) { return; }
  ROWS.length = M.nrows || 0;
  M.rows = ROWS.slice(0, M.nrows || 0);
  clampScroll();
  mgraphics.redraw();
}

const SB_W = 8;
let dragMode = "";
function scrollbar() {
  const n = M ? M.rows.length : 0, vis = visibleRows(), H = mgraphics.size[1];
  if (n <= vis) return null;
  const top = HEAD_H + 2, track = H - HEAD_H - 4;
  const th = Math.max(16, track * vis / n);
  const ty = top + (track - th) * scroll / (n - vis);
  return { x: LIST_W - SB_W - 2, top, track, th, ty, n, vis };
}
function visibleRows() { return Math.floor((mgraphics.size[1] - HEAD_H - 2) / ROW_H); }
function clampScroll() {
  const n = M ? M.rows.length : 0;
  scroll = Math.max(0, Math.min(scroll, n - visibleRows()));
}

// ------------------------------------------------------------ drawing helpers
function col(c) { mgraphics.set_source_rgba(c[0], c[1], c[2], c[3]); }
function rect(x, y, w, h, c) { col(c); mgraphics.rectangle(x, y, w, h); mgraphics.fill(); }
function rrect(x, y, w, h, r, c) { col(c); mgraphics.rectangle_rounded(x, y, w, h, r, r); mgraphics.fill(); }
function font(bold, size) { mgraphics.select_font_face(bold ? FONT_B : FONT); mgraphics.set_font_size(size); }
function tw(s) { return mgraphics.text_measure(String(s))[0]; }
function fit(s, w) {
  s = String(s);
  if (tw(s) <= w) return s;
  while (s.length > 1 && tw(s + "…") > w) s = s.slice(0, -1);
  return s + "…";
}
// A device path ("Rack › chain › Echo"): when it's too long, shorten the middle so the
// device's own name (the last part) stays readable.
function fitPath(s, w) {
  s = String(s);
  if (tw(s) <= w) return s;
  const parts = s.split(" › ");
  if (parts.length < 2) return fit(s, w);
  const last = parts[parts.length - 1];
  const a = parts[0] + " › … › " + last;
  if (parts.length > 2 && tw(a) <= w) return a;
  const b = fit(parts[0], Math.max(20, w - tw(" › " + last))) + " › " + last;
  if (tw(b) <= w) return b;
  return fit("… › " + last, w);
}
function text(s, x, y, c, w) { col(c); mgraphics.move_to(x, y); mgraphics.show_text(w ? fit(s, w) : String(s)); }
function textR(s, xr, y, c) { text(s, xr - tw(s), y, c); }
function wrap(s, w, maxLines) {
  const words = String(s).split(" "), out = [];
  let line = "";
  words.forEach(wd => {
    const t = line ? line + " " + wd : wd;
    if (tw(t) <= w) line = t; else { if (line) out.push(line); line = wd; }
  });
  if (line) out.push(line);
  if (out.length > maxLines) { out.length = maxLines; out[maxLines - 1] = fit(out[maxLines - 1] + " …", w); }
  return out;
}
function dot(x, y, r, c) { col(c); mgraphics.ellipse(x - r, y - r, r * 2, r * 2); mgraphics.fill(); }
function hit(x, y, w, h, msg) { hits.push({ x, y, w, h, msg }); }
function button(label, x, y, w, h, msg, kind) {
  const fill = kind === "primary" ? C.amber : kind === "blue" ? C.blue : (pressed === label ? C.btnHi : C.btn);
  rrect(x, y, w, h, 3, fill);
  font(true, 9.5);
  const tc = kind ? [0.08, 0.08, 0.08, 1] : C.text;
  text(label, x + (w - tw(label)) / 2, y + h / 2 + 3.5, tc);
  hit(x, y, w, h, msg);
}

// ------------------------------------------------------------ paint
function paint() {
  const W = mgraphics.size[0], H = mgraphics.size[1];
  hits = [];
  rect(0, 0, W, H, C.bg);
  if (!M) { font(false, 10); text("PDC Helper — scanning the Set…", 12, 20, C.dim); return; }
  paintList(H);
  paintSide(W, H);
}

function paintList(H) {
  rrect(0, 0, LIST_W, H, 3, C.list);
  rect(0, 0, LIST_W, HEAD_H, C.head);
  font(true, 8.5);
  text("DEVICE", 20, 12, C.dim);
  const src = M.filter === 3;
  text(src ? "ADDS" : "EARLY BY", 214, 12, C.dim);
  const colLabel = src ? "AFFECTS" : "CORRECTION", colEnd = 322 + tw(colLabel);
  // the view menu: a small button at the right of the header
  font(false, 8.5);
  const flabel = fit(viewName(M.filter), 120) + (M.sort && !src ? " · by ms" : "") + " ▾";
  const fw = tw(flabel) + 12, fx = LIST_W - 4 - fw;
  rrect(fx, 2, fw, HEAD_H - 4, 3, menuOpen ? C.btnHi : C.btn);
  text(flabel, fx + 6, 12, C.text);
  hit(fx, 0, fw, HEAD_H, ["menu"]);
  font(true, 8.5);
  if (colEnd + 6 < fx) text(colLabel, 322, 12, C.dim);

  const rows = M.rows, vis = visibleRows();
  const maxMs = rows.reduce((m, r) => Math.max(m, r.ms), 0) || 1;
  if (!rows.length) {
    font(false, 10);
    const empty = M.scanning ? "Reading the Set…"
      : M.filter === 1 ? "Nothing is running early."
      : M.filter === 3 ? "Nothing in this Set adds latency."
      : M.filter === 4 ? "Nothing needs attention."
      : M.filter === 5 ? "Nothing is linked yet."
      : M.filter === 6 ? (M.trackSel ? "No devices on " + (M.trackName || "that track") + "." : "Select a track in Live, then come back to PDC Helper.")
      : "No tempo-synced devices or plug-ins found.";
    text(empty, 20, HEAD_H + 22, M.filter === 4 && !M.scanning ? C.green : C.dim);
  }
  for (let v = 0; v < vis && v + scroll < rows.length; v++) {
    const i = v + scroll, r = rows[i], y = HEAD_H + 1 + v * ROW_H;
    if (r.sel) rect(0, y, LIST_W, ROW_H, C.sel);
    else if (i === hover) rect(0, y, LIST_W, ROW_H, C.hover);
    const sc = ST[r.st] || C.dim;
    dot(10, y + ROW_H / 2, 3, sc);
    // name: track › device
    font(false, 9.5);
    const tname = fit(r.t, 70);
    text(tname, 20, y + 11, C.dim);
    const tx = 20 + tw(tname) + 4;
    text("›", tx, y + 11, C.faint);
    text(fitPath(r.d, 206 - (tx + 9)), tx + 9, y + 11, r.st === "off" ? C.faint : C.text);
    // early-by bar + number
    rrect(214, y + 5, 46, 5, 2, C.track);
    if (r.ms > 0) rrect(214, y + 5, Math.max(3, 46 * r.ms / maxMs), 5, 2, ST[r.st] || C.faint);   // amber only where you can act
    font(false, 9);
    text(r.ms > 0 ? (r.ms < 10 ? r.ms.toFixed(2) : r.ms.toFixed(1)) + " ms" : "—", 266, y + 11, r.ms > 0 ? C.text : C.faint);
    // correction
    if (r.st === "suggest") {
      // no one-click accept in the row: the side panel says how to try it first
      let gx = 322;
      if (r.nw) { font(true, 7); rrect(gx, y + 3, 22, ROW_H - 6, 2, [0.12, 0.24, 0.4, 1]); text("NEW", gx + 3, y + 10.5, C.blue); gx += 26; font(false, 9); }
      text(r.txt, gx, y + 11, C.blue, LIST_W - SB_W - 6 - gx);
    } else {
      const pre = r.st === "fixed" ? (r.auto ? "AUTO " : "✓ ") : "";
      let x = 322;
      if (r.nw) {   // just started needing attention
        font(true, 7);
        rrect(x, y + 3, 22, ROW_H - 6, 2, [0.36, 0.26, 0.08, 1]);
        text("NEW", x + 3, y + 10.5, C.amber);
        x += 26;
      }
      if (pre === "AUTO ") {
        font(true, 7);
        rrect(x, y + 3, 24, ROW_H - 6, 2, [0.16, 0.32, 0.22, 1]);
        text("AUTO", x + 3, y + 10.5, C.green);
        x += 28;
      }
      font(false, 9);
      // what's left after the nearest whole step goes beside it in its own colour, and never gets cut off
      const rest = r.rest ? "· " + r.rest : "", room = LIST_W - SB_W - 6 - x - (rest ? tw(rest) + 4 : 0);
      const main = fit((pre === "✓ " ? "✓ " : "") + r.txt, room);
      text(main, x, y + 11, sc === C.faint ? C.dim : sc);
      if (rest) text(rest, x + tw(main) + 4, y + 11, C.purple);
    }
    hit(0, y, LIST_W, ROW_H, ["uiselect", i]);
  }
  // scrollbar: drag the handle, or click above/below it to move a page
  const sb = scrollbar();
  if (sb) {
    rrect(sb.x, sb.top, SB_W, sb.track, 3, [1, 1, 1, 0.05]);
    rrect(sb.x + 1, sb.ty, SB_W - 2, sb.th, 2, dragMode === "thumb" ? C.dim : C.faint);
  }
  // empty space below the rows: clicking it clears the selection
  const yEnd = HEAD_H + 1 + Math.min(vis, rows.length - scroll) * ROW_H;
  if (yEnd < H) hit(0, yEnd, LIST_W - SB_W - 4, H - yEnd, ["uiselect", -1]);
  if (menuOpen) paintMenu(H);
}

// the view menu, drawn over the list
function paintMenu(H) {
  const IH = 14, mw = 168, mx = LIST_W - 4 - mw, my = HEAD_H;
  const items = VIEWS.map(([f, name]) => ({ label: f === 6 ? viewName(6) : name, n: M.counts ? M.counts[f] : null, on: M.filter === f, msg: ["uifilter", f] }));
  items.push(null);   // separator
  items.push({ label: "Sort: most early first", on: !!M.sort, msg: ["uisort"] });
  const mh = items.reduce((h, it) => h + (it ? IH : 5), 4);
  rrect(mx - 1, my - 1, mw + 2, mh + 2, 4, C.line);
  rrect(mx, my, mw, mh, 4, C.head);
  let y = my + 2;
  items.forEach(it => {
    if (!it) { rect(mx + 6, y + 2, mw - 12, 1, C.line); y += 5; return; }
    if (it.on) rect(mx + 2, y, mw - 4, IH, C.sel);
    font(false, 9);
    text((it.on ? "✓ " : "   ") + it.label, mx + 8, y + 10, C.text, mw - 40);
    if (it.n !== null && it.n !== undefined) textR(String(it.n), mx + mw - 8, y + 10, it.label === "Needs attention" && it.n ? C.amber : C.dim);
    hits.push({ x: mx, y, w: mw, h: IH, msg: it.msg, menu: true });
    y += IH;
  });
}

function paintSide(W, H) {
  const x = SIDE_X, w = W - SIDE_X - 6;
  // header
  font(true, 11);
  text("PDC HELPER", x, 14, C.text);
  font(false, 8.5);
  text(VERSION, x + 69, 14, C.dim);
  // auto-link pill
  const on = M.auto;
  const pw = 62, px = x + w - pw;
  rrect(px, 3, pw, 15, 7.5, on ? [0.16, 0.32, 0.22, 1] : C.btn);
  dot(px + 9, 10.5, 3, on ? C.green : C.faint);
  font(true, 8.5);
  text("AUTO-LINK", px + 15, 14, on ? C.green : C.dim);
  hit(px, 3, pw, 15, ["uiauto"]);
  // rescan
  font(false, 11);
  text("↻", px - 16, 15, C.dim);
  hit(px - 20, 3, 16, 15, ["cmd", "rescan"]);
  // help
  const hx = px - 38;
  rrect(hx, 4, 14, 13, 6.5, M.side && M.side.help ? C.btnHi : C.btn);
  font(true, 9);
  text("?", hx + 4.5, 14, M.side && M.side.help ? C.text : C.dim);
  hit(hx - 2, 3, 18, 15, ["uihelp"]);

  // summary
  let head, hc;
  if (M.err && M.scanning) { head = "Couldn't read the Set"; hc = C.amber; }
  else if (M.scanning) { head = "Reading the Set…" + (M.progress ? " " + M.progress : ""); hc = C.dim; }
  else if (M.standby) { head = "Standing by"; hc = C.dim; }
  else if (!M.active) { head = "Off · no corrections applied"; hc = C.dim; }
  else if (M.attn && !M.open && !M.sugg) {head=M.attn+" need review";hc=C.amber;}
  else if (M.fixable === 0) { head = M.early ? "No active targets" : "No estimated offset"; hc = C.green; }
  else if (M.fixed === M.fixable) { head = M.fixed + " applied · verify by ear"; hc = C.green; }
  else {
    const parts = [];
    if (M.fixed) parts.push(M.fixed + " applied");
    if (M.sugg) parts.push(M.sugg + (M.sugg === 1 ? " possible fix" : " possible fixes"));
    if (M.open) parts.push(M.open + " not applied");
    head = parts.join(" · "); hc = M.open ? C.amber : C.blue;
  }
  // the summary jumps to "Needs attention" when there's something to do
  const jump = !M.scanning && !M.standby && M.active && M.attn > 0 && M.filter !== 4;
  if (jump) head += " ›";
  font(true, 10.5);
  text(head, x, 34, hc, w);
  if (jump) hit(x, 23, Math.min(w, tw(head) + 4), 14, ["uifilter", 4]);
  font(false, 9);
  if (M.notice && !M.err) text(M.notice, x, 47, M.noticeGood ? C.green : C.amber, w);
  else text(M.err ? M.err
     : M.sort && M.reads ? M.scan+"ms / "+M.wall+"ms · peak "+M.peakTick+"ms · "+M.reads+" calls"
     : DIAG ? M.devs + " dev · " + M.scan + " ms/" + M.slices + " · max " + M.slice + " · " + M.slow
     : M.scanning ? "" : (M.early ? "Max " + M.max.toFixed(1) + " ms upstream · " : "") + (M.sr / 1000).toFixed(1) + " kHz · " + M.bpm + " BPM", x, 47, C.dim, w);
  rect(x, 54, w, 1, C.line);

  // selected device
  const s = M.side;
  let y = 67;
  if (s.title) {
    font(true, 10);
    text(fitPath(s.title, s.canTest ? w - 64 : w), x, y, C.text);
    if (s.canTest) button("Test this", x + w - 58, y - 10, 58, 14, ["uitest", "ask"]);
    y += 11;
    font(false, 8.5);
    text(s.sub, x, y, C.dim, w);
    y += 2;
  }
  font(false, 9);
  const lines = wrap(s.text, w, s.help ? 6 : s.title ? (M.filter === 3 || s.test ? 6 : s.note ? 1 : 2) : 6);
  lines.forEach((ln, k) => text(ln, x, y + 11 + k * 11, s.test === "done" ? (s.good ? C.green : C.amber) : s.title ? C.text : C.dim));
  if (s.note) text(s.note, x, y + 11 + lines.length * 11, C.purple, w);

  // colour key, in the space that's free while no device is selected
  if (s.legend && !s.title) {
    const keys = [[C.green, "corrected"], [C.amber, "needs a fix"], [C.blue, "possible fix"],
                  [C.red, "problem"], [C.faint, "in time / can't fix"], [C.purple, "nearest step"]];
    font(false, 8.5);
    keys.forEach(([c, label], k) => {
      const kx = x + (k % 2) * Math.floor(w / 2), ky = 116 + Math.floor(k / 2) * 13;
      dot(kx + 3, ky - 3, 3, c);
      text(label, kx + 10, ky, C.dim, Math.floor(w / 2) - 12);
    });
  }

  // buttons (the parameter / mode / cycle menus sit above this view at y 108 and 128)
  if (s.help) {
    const bw = (w - 6) / 2;
    if (s.help > 1) button("‹ Back", x, 152, bw, 15, ["uihelp", s.help - 1]); else button("Close", x, 152, bw, 15, ["uihelp", 0]);
    if (s.help < s.helpN) button("Next ›", x + bw + 6, 152, bw, 15, ["uihelp", s.help + 1]); else button("Close", x + bw + 6, 152, bw, 15, ["uihelp", 0]);
  } else if (s.test) {
    const b = s.test === "ask" ? (s.ready ? [["Start test", "go", "blue"], ["Cancel", "close"]] : [["Close", "close"]])
      : s.test === "done" ? (s.canLink ? [["Link it", "link", "blue"], ["Close", "close"]] : [["Close", "close"]]) : s.test === "clean" ? [] : [["Stop", "stop"]];
    const bw = (w - 6) / 2;
    b.forEach((d, k) => button(d[0], x + k * (bw + 6), 149, bw, 15, ["uitest", d[1]], d[2]));
  } else if (s.title) {
    // up to three buttons: link/unlink, the hold-to-compare button, show in Live
    const btns = [];
    if (s.primary === "Unlink") btns.push(["Unlink", ["cmd", "unlink"]]);
    else if (s.primary === "Link it") btns.push(["Link it", ["cmd", "link"], "blue"]);
    else if (s.primary === "Link") btns.push(["Link", ["cmd", "link"], "primary"]);
    if (s.cmp) btns.push([s.cmp, ["compare", 1], s.cmpOn ? "primary" : ""]);
    if (s.show) btns.push(["Show in Live", ["cmd", "show"]]);
    const n = Math.max(2, btns.length), bw = (w - 6 * (n - 1)) / n;
    btns.forEach((b, k) => button(b[0], x + k * (bw + 6), 149, bw, 15, b[1], b[2]));
  }
}

// ------------------------------------------------------------ mouse
function find(x, y) {
  for (let k = hits.length - 1; k >= 0; k--) {
    const h = hits[k];
    if (x >= h.x && x <= h.x + h.w && y >= h.y && y <= h.y + h.h) return h;
  }
  return null;
}

function onclick(x, y) {
  if (menuOpen) {   // a click anywhere closes the menu; on an item, it also chooses it
    menuOpen = false;
    const h = find(x, y);
    if (h && h.menu) { scroll = 0; outlet(0, h.msg); }
    mgraphics.redraw();
    return;
  }
  dragY = (x < LIST_W && y > HEAD_H) ? y : null;
  dragScroll = scroll;
  dragMode = "";
  const sb = scrollbar();
  if (sb && x >= sb.x - 2 && x < LIST_W && y > HEAD_H) {
    if (y >= sb.ty && y <= sb.ty + sb.th) dragMode = "thumb";
    else { scroll += (y < sb.ty ? -1 : 1) * (sb.vis - 1); clampScroll(); dragY = null; }
    mgraphics.redraw();
    return;
  }
  const h = find(x, y);
  if (!h) return;
  if (h.msg[0] === "menu") { menuOpen = true; dragY = null; mgraphics.redraw(); return; }
  if (h.msg[0] === "compare") { holding = true; dragY = null; }
  if (h.msg[0] === "uifilter") scroll = 0;
  outlet(0, h.msg);
}
onclick.local = 1;

// double-click a device: show it in Live
function ondblclick(x, y) {
  if (menuOpen) return;
  const h = find(x, y);
  if (h && h.msg[0] === "uiselect" && h.msg[1] >= 0) outlet(0, ["uishow", h.msg[1]]);
}
ondblclick.local = 1;

function ondrag(x, y, but) {
  if (!but) {
    if (holding) { holding = false; outlet(0, ["compare", 0]); }
    dragY = null; if (dragMode) { dragMode = ""; mgraphics.redraw(); } return;
  }
  if (dragY === null || !M) return;
  if (dragMode === "thumb") {
    const sb = scrollbar();
    if (!sb) return;
    const ns = Math.round(dragScroll + (y - dragY) * (sb.n - sb.vis) / Math.max(1, sb.track - sb.th));
    if (ns !== scroll) { scroll = ns; clampScroll(); mgraphics.redraw(); }
    return;
  }
  const rowsMoved = Math.round((dragY - y) / ROW_H);
  const ns = dragScroll + rowsMoved;
  if (ns !== scroll) { scroll = ns; clampScroll(); mgraphics.redraw(); }
}
ondrag.local = 1;

function onidle(x, y) {
  let h = -1;
  if (M && x < LIST_W && y > HEAD_H) {
    const v = Math.floor((y - HEAD_H - 1) / ROW_H);
    if (v >= 0 && v + scroll < M.rows.length) h = v + scroll;
  }
  if (h !== hover) { hover = h; mgraphics.redraw(); }
}
onidle.local = 1;

function onidleout() {
  if (holding) { holding = false; outlet(0, ["compare", 0]); }
  if (hover !== -1) { hover = -1; mgraphics.redraw(); }
}
onidleout.local = 1;

function onresize() { clampScroll(); mgraphics.redraw(); }
onresize.local = 1;
