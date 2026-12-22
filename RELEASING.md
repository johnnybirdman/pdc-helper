# Making a new version

1. Change the code in `src/`.
2. Run the tests: `node tests/run_tests.js` (all must pass), then build a test device (step 3) and run
   `node tests/regression.cjs "Test builds/PDC Helper <version> test.amxd"` (all PASS).
   Test the probe's measuring: `node probe/test_analysis.js`.
   For big-Set timing: `node tests/run_tests.js src/PDCFixer.js src/PDCView.js --stress`.
3. Try a test build in Live: `python3 src/build_amxd.py --diag --install`
   (shows reading times in the panel; never share a test build).
4. Pick the new version number in `src/VERSION`:
   * fixes only: last number (0.3.0 → 0.3.1)
   * new features: middle number (0.3.1 → 0.4.0)
   * 1.0.0 once testers confirm it works well
5. Add an entry for it at the top of `CHANGELOG.md`, with the date.
6. Build the release: `python3 src/build_amxd.py --release --install`
   This makes `Releases/<version>/` with the device, README, CHANGELOG and the zip to share.
7. Remove the older `PDC Fixer …amxd` or `PDC Helper …amxd` from the User Library.
8. If the panel or its wording changed, update the picture guide. The panels are drawn from the
   device code, so no screenshots are needed: edit the text in `Images/guide-src/guide.py` if needed
   (it has the version label), then run `python3 guide.py` from inside `Images/guide-src` (needs
   reportlab and node). It rewrites `Images/guide-*.png` (for posts) and `Images/PDC Helper Guide.pdf`
   (goes in the zip). Do this before step 6.

The device's Max patch lives in `src/patcher.json`; `build_amxd.py` puts the two .js files into it.

The device was called PDC Fixer up to 0.4.2, and the source files kept their names. The PDC Probe (`probe/`) is
built by the same command and packed inside the device, which writes it next to itself when a test first needs it.
