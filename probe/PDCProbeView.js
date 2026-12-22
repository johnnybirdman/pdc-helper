mgraphics.init(); mgraphics.relative_coords = 0; mgraphics.autofill = 0;
let M = { role: 0, lines: ["PDC PROBE", "", ""], tint: 0 };
function model(s) { try { M = JSON.parse(decodeURIComponent(String(s))); } catch (e) {} mgraphics.redraw(); }
const C = [[0.88, 0.88, 0.88], [1, 0.69, 0.23], [0.36, 0.82, 0.52]];
function put(s, x, y, size, c, w) {
  mgraphics.select_font_face("Ableton Sans Medium"); mgraphics.set_font_size(size); mgraphics.set_source_rgba(c[0], c[1], c[2], 1);
  let line = "";
  for (const word of s.split(" ")) { const t = line ? line + " " + word : word;
    if (mgraphics.text_measure(t)[0] > w && line) { mgraphics.move_to(x, y); mgraphics.show_text(line); y += size + 4; line = word; } else line = t; }
  mgraphics.move_to(x, y); mgraphics.show_text(line); return y + size + 4;
}
function paint() {
  const W = mgraphics.size[0], H = mgraphics.size[1];
  mgraphics.set_source_rgba(0.118, 0.118, 0.122, 1); mgraphics.rectangle(0, 0, W, H); mgraphics.fill();
  put("PDC PROBE · " + M.lines[0], 10, 18, 9, [0.55, 0.55, 0.57], W - 20);
  const y = put(M.lines[1], 10, 66, 12, C[M.tint], W - 20); put(M.lines[2], 10, y + 4, 9.5, [0.65, 0.65, 0.67], W - 20);
}
