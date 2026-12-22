# Changelog

All notable changes to PDC Helper (called PDC Fixer up to 0.4.2). Newest first. Version numbers follow MAJOR.MINOR.PATCH; while the version is below 1.0, PDC Helper is still early and things may change between releases.

## 0.5.0 (2026-12-21)

* **New name: PDC Helper.** It’s the same device, now that it also measures. Delete PDC Fixer from a Set before you add PDC Helper, and make any manual links again.
* **Test this.** Measures a device with test noise and tells you how early it runs without the correction and with it. It takes about 30 seconds. PDC Helper adds the probes it needs by itself and removes them afterwards. The noise stays inside the track, so you don’t hear it. In tests with 10 ms of latency, it measured Auto Pan at 10.0 ms early without the correction and 0.0 ms off with it.
* It works on effects that change the level or the filtering in time with the beat. Pitch effects such as Shifter can’t be measured.
* **Corrected to the nearest step.** A knob that only moves in whole steps used to show red (“partial”) even when it was as close as it could get. It now counts as corrected, with what’s left over in purple (“1.1 ms late”). Red still means most of the latency is left.
* The “Large phase shift” warning no longer hides the text about the nearest step, unless the control is automated.
* Tested in Live 12.4.17 and the Live 13 beta on a Mac. Not yet tried on Windows.

## 0.4.2 (2026-12-21)

* **Much lower CPU use.** PDC Fixer re-read every linked device and rescanned the Set at full speed even when nothing was changing. It now checks lightly while things are steady, and goes back to full speed when you move a control, change the tempo or automate a linked control. In a small test Set in the Live 13 beta on a Mac, it went from about 20% to about 7% of one CPU core during playback.
* Newly added latency can take about 5 seconds to be noticed while the Set has been sitting still, or longer in a very big Set. Selecting a device or track makes it look sooner, and ↻ rescans right away.

## 0.4.1 (2026-12-21)

* **No more long freezes after big track edits.** Duplicating or deleting many tracks at once could freeze Live for 10–30 seconds with PDC Fixer in the Set, even bypassed, and it got worse the longer the Set was open. PDC Fixer now reuses its connections to Live instead of leaving old ones behind. In a 33-track test Set, duplicating 26 tracks went from 13.9 s to 8.9 s (8.0 s without PDC Fixer).

## 0.4.0 (2026-12-21)

### Timing
* **Auto Pan, Auto Filter and Shifter follow tempo changes**, including during an export. The correction is driven by the host tempo as a signal, so it doesn’t wait for a scan.
* **Plug-in controls that move in whole steps** (a phase knob in whole degrees, for example) get the nearest step.
* **Send loops between returns** no longer count their latency twice for the tracks after them. A synced device inside the loop is linked but held, and shown in red.
* **New warning: “rate automated”.** If the LFO rate of a linked device is automated, the row turns red. The correction stays applied, but it’s only right for the rate PDC Fixer last read.
* Routing: nested Live routing values, grouped tracks and rack moves are handled; parameter paths are rechecked after structural changes.

### Interface
* **Clearer suggestions.** A control PDC Fixer can’t confirm shows as a blue “try <control>?”. The colour key calls it a “possible fix”, and the button is **Link it**. Hold the try button while playing and link it only if the pulse lands in time.
* Advanced links: custom cycles and periods, saved profiles, and several links per device, within 32 corrected devices.

### Performance
* Background scans do their work in small slices, look at changed devices first, and reuse the routing calculation when nothing changed. Tested with 500 tracks.

### Tested (Live 12.4.17 and the Live 13 beta, Mac)
* Exports at 150 → 100 → 150 BPM, smooth tempo ramps, Freeze and Bounce Track in Place, saving and reopening, sidechains, return feedback loops, and dense automation on a linked Auto Filter.
* Known limits are listed in the README: Auto Filter right after a tempo change, plug-ins without a timing control, whole-degree phase controls, and automated LFO rates.

### Also in 0.4.0
#### Added
* **Views with counts.** The view menu is now a real drop-down, with the number of devices in each view. New views:
  * **Needs attention**: only amber, blue and red rows, the ones you can or should act on.
  * **Corrected**: every linked device.
  * **Track: …**: the devices on the last track you selected in Live.

  Views follow the Set as it changes: a device that starts needing attention later shows up at the next scan.
* **Sort: most early first**, in the same menu.
* **Change notices.** When new latency puts devices early, the panel says so for a few seconds (for example "Auto Filter now 23.7 ms early · corrected (Gullfoss)"), and a device that has just started needing attention is marked **NEW**.
* **Hold to compare.** **Hold: bypass** takes a device's correction off while you hold it. **Hold: try** applies the chosen knob while you hold it, before you link it, which makes checking a possible fix quick.
* **Double-click a device** to show it in Live.
* **Help.** The **?** button shows three short pages: why devices run early, what the views are, and how to use the controls.
* The summary at the top right is clickable when something needs attention: it jumps to **Needs attention**.
* **Picture guide** (`PDC Fixer Guide.pdf`, in the zip): five pages on the panel, working with one device, possible fixes and tempo changes.

#### Changed
* The device you selected stays in the list until you click another one or the empty space below the rows, even if linking it means it no longer fits the view. It also stays selected, with its buttons, when you switch to another view it's in. Clicking the empty space now clears the selection.
* **↻** now confirms it worked: "Rescanning…" straight away, then "Rescanned · 52 devices read" when the new read is done. Before, nothing visible happened.
* While nothing is selected, the side panel says that clicking a device gives you its controls (Link, Hold: bypass, Show in Live).
* The view and the sort order are saved with the Set.

#### Fixed
* **"Audio To" another track is now followed.** If a track's output goes to another track's input, the latency on the way now counts for the devices on that track. Before, they were shown as in time.
* A Live device you unlinked yourself said "no offset knob to correct it". It now says it isn't linked and that **Link** corrects it.
* A track whose output goes somewhere other than Main (Sends Only, Ext. Out or another track) no longer counts towards Main's latency.
* If PDC Fixer's saved links were loaded again while it was running, the old corrections weren't released, so a knob could be corrected twice. They're now released first, and any correction left without a link is removed at the next scan.

## 0.3.2 (2026-12-19)

### Fixed
* **Echo (and other Live devices) no longer get a wrong knob suggested.** In Live's own devices a knob called "Phase" sets how far apart the left and right LFOs run, not where the LFO sits in time, so linking it changed the stereo movement instead of the timing. PDC Fixer now only suggests an "Offset" knob for Live's devices, and shows "no offset control" for Echo. If you accepted the "LFO Phase?" suggestion on an Echo, click the row and press Unlink.

### Changed
* **Guesses look like guesses.** For a plug-in, PDC Fixer guesses which knob moves its LFO in time, and the guess can be wrong. The list now says "guess: <knob>?", the one-click Accept button in the list is gone, and the side panel tells you to turn that knob while playing and press **Link guess** only if the wobble shifts in time.
* **Devices inside racks are readable.** A long rack path is shortened in the middle ("Guitar Amp Stack › … › Echo") so the device's own name always shows.
* **Says where the latency comes from.** For a synced device that can't be corrected, the side panel now names the devices whose latency is ahead of it.
* **Amber means "you can do something".** The early-by bar now takes the row's colour, the same as its dot:
  * green: corrected
  * amber: early and not corrected yet (you can link it)
  * blue: a guess to check before linking
  * red: a problem with a link (knob gone, mapped to a macro, or over the limit)
  * grey: in time, or can't be corrected (no offset control); nothing to do
* **Colour key.** While no device is selected, the right side of the panel shows what the colours mean.
* **Easier scrolling.** The list now has a proper scrollbar: drag the handle, or click above or below it to move a page. Dragging the list itself still works too. (Max for Live panels don't receive the scroll wheel or arrow keys, so those can't scroll it.)

### Tested
* On the Live 13 beta, the correction holds in exported audio, Freeze and Bounce in Place, sample-rate changes (44.1 and 48 kHz), Undo, saving and reopening, and with your own automation on the linked knob.
* Switching a plug-in off doesn't remove its latency: Live keeps compensating for it, so PDC Fixer keeps correcting for it too. The README now says so.

## 0.3.1 (2026-12-19)

### Fixed
* **Very large Sets.** In a Set with about 1,000 devices, 0.3.0 stayed on "Reading the Set…" for good and made Live lag. Two causes, both fixed:
  * The first read went through every parameter of every one of Live's own devices. It now reads the parameters once per kind of device (once for all Auto Filters, once for all Roars, and so on), and plug-ins of the same kind are searched for a phase knob once. In that Set the first read went from minutes to about 15–20 seconds, and Live stays responsive while it runs.
  * The finished list was sent to the panel as one message, and with hundreds of rows Max dropped it, so the panel never updated. Rows are now sent one at a time.
* Racks are no longer checked for sync settings: a macro can't be synced to the beat.
* Tested on Live 12.4.17 and the Live 13 beta (13.0b32) with a Set of about 1,000 devices.

### Added
* While reading a Set for the first time, the panel shows how far it has got (for example "Reading the Set… track 63 of 143").
* If reading the Set fails, the panel says so and shows the error, instead of waiting forever.

### Changed
* The version number is now part of the file name: `PDC Fixer 0.3.1.amxd`.

## 0.3.0 (2026-12-19)

### Fixed
* **No more GUI lag in big Sets.** PDC Fixer used to read the whole Set in one go every 1.5 seconds; in Live's 154-device Suite demo Set that froze Live's screen for about a quarter of a second each time. It now reads the Set in small pieces of a few milliseconds each, spread out over time, and reads much less on each pass. In the same Set with 32 extra heavy plug-ins added (190 devices), a full pass now takes about 120 ms in total, in pieces of 5 ms or less. Bigger Sets are rescanned less often, so the load stays low.

### Added
* The version number is shown next to the title in the device panel.
* While it reads a Set for the first time, the panel says "Reading the Set…".
* This changelog.

### Changed
* Tested on the current release of Live 12 (12.4.17) and on the Live 13 beta (13.0b32), with the same results in both.
* Device and chain names are re-checked every few passes instead of every pass, so a rename can take a few seconds to show.

## 0.2.0 (2026-12-18)

### Added
* **Latency sources** view (click the filter until it reads "Latency sources"): every device that adds latency, largest first, with how many synced devices it pushes early and whether they're corrected.
* **Show in Live** button: selects the device's track and shows the device.
* Drum Rack return chains are included when adding up latency.

### Changed
* Which of Live's own devices are locked to the beat is now read from their settings (for example Roar's "LFO 1 Mode: Synced" or Echo's "LFO Sync: On") instead of a fixed list of device names, so devices like Roar, Echo, Delay and Spectral Time are caught when their LFO or retrigger is synced and in use. Delay-time sync is ignored.
* Live's LFO and Shaper are shown as "in time · aligned by Live" instead of being offered a correction. Live already lines up their output with the audio; accepting the old suggestion would have put them out of time.
* Up to 32 devices can be corrected at once (was 16).

## 0.1.0 (2026-12-18)

First public version.

* Finds every tempo-synced device that runs early because of plug-in latency ahead of it, through racks, groups, returns, "Audio From" routing and Main.
* Auto Pan, Auto Filter and Shifter are linked automatically to their LFO Offset; plug-ins get a suggested phase or offset control to accept.
* Corrections are applied as modulation, so knobs keep their values and everything is removed when the device is turned off or deleted.
* Rescans every 1.5 seconds and keeps up with tempo, rate and Set changes.
