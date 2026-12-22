"""Build the PDC Helper device (Max for Live audio effect) from patcher.json, PDCFixer.js and PDCView.js.

Usage:  build_amxd.py --release   Releases/<version>/PDC Helper <version>.amxd, plus README.md,
                                  CHANGELOG.md, the picture guide (Images/PDC Helper Guide.pdf) and
                                  "PDC Helper <version>.zip" (all of them) in the same folder. Refuses if
                                  CHANGELOG.md has no finished entry for the version.
        build_amxd.py --diag      Test builds/PDC Helper <version> test.amxd: shows reading times
                                  in the panel and logs to a file. Never share this one.
        build_amxd.py --test      the same file without the logging
        add --install             also copy the built device into Live's User Library
The version number lives in src/VERSION. Run the tests first: node tests/run_tests.js

patcher.json holds the device's Max patch (32 modulation slots, host-tempo wiring, the panel).
This script puts the current PDCFixer.js and PDCView.js into it and writes the .amxd container:
    'ampf' <le32 4> 'aaaa'  'meta' <le32 4> <le32 0>  'ptch' <le32 len> <patcher JSON, NUL-terminated>
"""
import base64, json, os, re, shutil, struct, subprocess, sys, tempfile, zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, ".."))
ARGS = [a for a in sys.argv[1:] if a.startswith("--")]
DIAG = "--diag" in ARGS
RELEASE = "--release" in ARGS
INSTALL = "--install" in ARGS
USER_LIBRARY = "/Volumes/AbletonSSD/Ableton/UserLibrary/User Library"
TEST = "--test" in ARGS
NAME = "PDC Helper"
if DIAG + RELEASE + TEST != 1: sys.exit(__doc__)
VERSION = open(os.path.join(HERE, "VERSION")).read().strip()
assert re.fullmatch(r"\d+\.\d+\.\d+", VERSION), "src/VERSION must look like 0.4.0"

patch = json.load(open(os.path.join(HERE, "patcher.json"), encoding="utf-8"))
boxes = {b["box"]["id"]: b["box"] for b in patch["patcher"]["boxes"]}
code = open(os.path.join(HERE, "PDCFixer.js"), encoding="utf-8").read()
view = open(os.path.join(HERE, "PDCView.js"), encoding="utf-8").read()
view, n = re.subn(r'const VERSION = "[^"]*"', 'const VERSION = "' + VERSION + '"', view, count=1)
assert n == 1, "PDCView.js: no VERSION line"
# the probe travels inside the device, which writes it next to itself when a test first needs it
with tempfile.TemporaryDirectory() as tmp:
    probe = os.path.join(tmp, "probe.amxd")
    subprocess.run([sys.executable, os.path.join(ROOT, "probe", "build_probe.py"), "--out", probe], check=True, stdout=subprocess.DEVNULL)
    probe = base64.b64encode(open(probe, "rb").read()).decode()
for a, b in [('let PROBE_B64 = ""', 'let PROBE_B64 = "' + probe + '"'), ('"PDC Probe.amxd"', '"PDC Probe ' + VERSION + '.amxd"')]:
    assert code.count(a) == 1, a
    code = code.replace(a, b)
if DIAG:
    code = code.replace("const DIAG_STEPS = false", "const DIAG_STEPS = true")
    view = view.replace("const DIAG = false", "const DIAG = true")
boxes["js"]["code"] = code
boxes["view"]["textfile"]["text"] = view

body = json.dumps(patch, indent="\t", ensure_ascii=False).encode("utf-8") + b"\n\0"
data = struct.pack("<4sI4s4sII4sI", b"ampf", 4, b"aaaa", b"meta", 4, 0, b"ptch", len(body)) + body

if RELEASE:
    changelog = open(os.path.join(ROOT, "CHANGELOG.md"), encoding="utf-8").read()
    head = re.search(r"^## \[?" + re.escape(VERSION) + r"\]?(.*)$", changelog, re.M)
    if not head: sys.exit("CHANGELOG.md has no entry for " + VERSION)
    if "progress" in head.group(1): sys.exit("CHANGELOG.md: the " + VERSION + " entry still says it's in progress")
    outdir = os.path.join(ROOT, "Releases", VERSION)
    name = NAME + " " + VERSION + ".amxd"
else:
    outdir = os.path.join(ROOT, "Test builds")
    name = NAME + " " + VERSION + " test.amxd"
os.makedirs(outdir, exist_ok=True)
out = os.path.join(outdir, name)
open(out, "wb").write(data)
print("wrote", out, len(data), "bytes")

if RELEASE:
    # the picture guide (Images/PDC Helper Guide.pdf, made by Images/guide-src/guide.py) goes next to the README
    guides = [f for f in ["PDC Helper Guide.pdf"] if os.path.exists(os.path.join(ROOT, "Images", f))]
    for doc in ["README.md", "CHANGELOG.md"]:
        shutil.copyfile(os.path.join(ROOT, doc), os.path.join(outdir, doc))
    for g in guides:
        shutil.copyfile(os.path.join(ROOT, "Images", g), os.path.join(outdir, g))
    zpath = os.path.join(outdir, NAME + " " + VERSION + ".zip")
    with zipfile.ZipFile(zpath, "w", zipfile.ZIP_DEFLATED) as z:
        for f in [name, "README.md", "CHANGELOG.md"] + guides:
            z.write(os.path.join(outdir, f), f)
    print("wrote", zpath)

if INSTALL:
    dest = os.path.join(USER_LIBRARY, name)
    shutil.copyfile(out, dest)
    print("installed", dest)
    others = [f for f in os.listdir(USER_LIBRARY) if f.startswith(("PDC Fixer", "PDC Helper")) and f.endswith(".amxd") and f != name]
    if others: print("note: the User Library also has", ", ".join(others))
