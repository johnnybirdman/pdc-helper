"""Build the PDC Probe device: python3 build_probe.py [--log FILE] [--out FILE]"""
import json, os, struct, sys
H = os.path.dirname(os.path.abspath(__file__)); arg = lambda n, d: sys.argv[sys.argv.index(n) + 1] if n in sys.argv else d
rd = lambda f: open(os.path.join(H, f), encoding="utf-8").read()
code = rd("analysis.js") + rd("PDCProbe.js").replace('const LOG = ""', "const LOG = " + json.dumps(arg("--log", "")))
p = json.load(open(os.path.join(H, "../src/patcher.json"), encoding="utf-8")); P = p["patcher"]
old = {b["box"]["id"]: b["box"] for b in P["boxes"]}
boxes, lines = [], []
def add(id, ni, no, text=None, sig=0, **k):
    b = dict(id=id, maxclass="newobj", numinlets=ni, numoutlets=no, outlettype=["signal" if i < sig else "" for i in range(no)], patching_rect=[20 + 130 * (len(boxes) % 7), 20 + 40 * (len(boxes) // 7), 120, 20], fontname="Arial Bold", fontsize=10.0)
    if text: b["text"] = text
    b.update(k); boxes.append({"box": b})
def wire(*pairs):
    for a, i, b, j in pairs: lines.append({"patchline": {"source": [a, i], "destination": [b, j]}})
def param(id, name, rect, kind, **k):
    v = dict(parameter_longname=name, parameter_shortname=name, parameter_type=2, parameter_mmax=1, parameter_enum=kind, parameter_initial_enable=1, parameter_initial=[0])
    add(id, 1, k.pop("no"), parameter_enable=1, varname=id, presentation=1, presentation_rect=rect, saved_attribute_attributes={"valueof": v}, **k)
add("in", 2, 2, "plugin~", 2); add("out", 2, 2, "plugout~", 2)
add("dev", 1, 3, "live.thisdevice"); add("defer", 1, 1, "deferlow")
add("names", 2, 1, maxclass="message", text="names ---probenoise ---proberec")
add("noise", 1, 2, "buffer~ ---probenoise 1000 1"); add("rec", 1, 2, "buffer~ ---proberec 10 5")
add("dry", 2, 2, "line~ 1.", 1)
add("tp", 1, 1, "pack 0. 20"); add("dp", 1, 1, "pack 1. 20")
for c in "lr": add("d" + c, 2, 1, "*~", 1); add("s" + c, 2, 1, "+~", 1)
outer = (boxes, lines); boxes, lines = [], []
for k in range(4): add("i%d" % k, 0, 1, maxclass="inlet", index=k + 1)      # audio L, audio R, record on/off, noise level
add("o0", 1, 0, maxclass="outlet", index=1)
for k, b in enumerate(boxes): b["box"]["patching_rect"] = [20 + 60 * k, 20 if k < 4 else 400, 30, 30]   # Max numbers inlets left to right
add("pos", 1, 1, "plugphasor~", 1); add("wave", 3, 1, "wave~ ---probenoise", 1)
add("host", 1, 9, "plugsync~"); add("ppq", 1, 1, "sig~ 0.", 1)
add("tl", 2, 2, "line~ 0.", 1); add("tm", 2, 1, "*~", 1)
add("record", 7, 1, "record~ ---proberec 5", 1)
wire(("pos",0,"wave",0),("wave",0,"tm",0),("i3",0,"tl",0),("tl",0,"tm",1),("tm",0,"o0",0),("host",6,"ppq",0),
     ("i2",0,"record",0),("i0",0,"record",0),("i1",0,"record",1),("wave",0,"record",2),("pos",0,"record",3),("ppq",0,"record",4))
inner = dict(fileversion=1, appversion=P["appversion"], classnamespace="box", rect=[80, 80, 640, 480], boxes=boxes, lines=lines)
boxes, lines = outer
add("work", 4, 1, "p measure", 1, patcher=inner); add("mute", 1, 1, "mute~")
add("bus", 0, 1, "r pdcprobe_tone"); add("busp", 1, 1, "prepend tone")
add("rc", 0, 1, "r pdcprobe_cmd"); add("rcp", 1, 1, "prepend remote")
add("js", 1, 8, maxclass="v8.codebox", code=code, filename="none", fontname="<Monospaced>", saved_object_attributes={"parameter_enable": 0})
v = old["view"]; v.update(presentation_rect=[0, 0, 300, 169], textfile=dict(v["textfile"], text=rd("PDCProbeView.js"))); boxes.append({"box": v})
param("role", "Role", [10, 26, 90, 18], ["Play", "Listen"], maxclass="live.tab", no=3, num_lines_patching=1, num_lines_presentation=1)
param("bref", "Reference", [110, 26, 85, 18], ["off", "on"], maxclass="live.text", no=2, text="Reference", texton="Measuring", mode=1)
param("bchk", "Check", [205, 26, 85, 18], ["off", "on"], maxclass="live.text", no=2, text="Check", texton="Measuring", mode=1)
add("rp", 1, 1, "prepend setrole"); add("fp", 1, 1, "prepend doref"); add("cp", 1, 1, "prepend check")
wire(("dev",0,"defer",0),("defer",0,"names",0),("names",0,"js",0),("bus",0,"busp",0),("busp",0,"js",0),("rc",0,"rcp",0),("rcp",0,"js",0),
     ("role",0,"rp",0),("rp",0,"js",0),("bref",0,"fp",0),("fp",0,"js",0),("bchk",0,"cp",0),("cp",0,"js",0),
     ("js",0,"tp",0),("tp",0,"work",3),("js",1,"dp",0),("dp",0,"dry",0),("js",2,"work",2),("in",0,"work",0),("in",1,"work",1),
     ("js",6,"mute",0),("mute",0,"work",0),("js",7,"rec",0),
     ("js",3,"view",0),("js",4,"bref",0),("js",5,"bchk",0))
for i, c in enumerate("lr"): wire(("in",i,"d"+c,0),("dry",0,"d"+c,1),("d"+c,0,"s"+c,0),("work",0,"s"+c,1),("s"+c,0,"out",i))
P.update(boxes=boxes, lines=lines, devicewidth=300.0, description="Measures how early a synced effect really is.", parameters={"parameterbanks": {}, "inherited_shortname": 1})
def checked(boxes, lines):
    ids = {b["box"]["id"]: b["box"] for b in boxes}
    assert len(ids) == len(boxes), "two objects share a name"
    for l in lines:
        (a, i), (b, j) = l["patchline"]["source"], l["patchline"]["destination"]; assert i < ids[a]["numoutlets"] and j < ids[b]["numinlets"], l
checked(boxes, lines); checked(inner["boxes"], inner["lines"])
body = json.dumps(p, ensure_ascii=False).encode() + b"\n\0"
out = arg("--out", os.path.join(H, "../Test builds/PDC Probe.amxd"))
open(out, "wb").write(struct.pack("<4sI4s4sII4sI", b"ampf", 4, b"aaaa", b"meta", 4, 0, b"ptch", len(body)) + body); print("wrote", out, len(body))
