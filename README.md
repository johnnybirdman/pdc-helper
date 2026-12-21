# PDC Fixer 0.4.0

PDC Fixer finds tempo-synced effects that run early because a plug-in ahead of them adds latency (a lookahead limiter, for example), and pulls them back in time by modulating their LFO offset or phase. It doesn't change the timing information Live sends to other plug-ins.

## Quick start

1. Open a copy of your Live Set and keep Live’s Delay Compensation on.
2. Drag `PDC Fixer 0.4.0.amxd` onto Main. Use one PDC Fixer per Set. Replace any earlier version.
3. Wait for the first scan to finish before you export.
4. Click the summary, or open **Needs attention** in the menu.
   * Green: corrected.
   * Amber: early and not corrected yet. Select it and press **Link**.
   * Blue: a possible fix PDC Fixer can’t confirm. Play, hold the **try** button, and press **Link it** only if the pulse lands in time. If it only changes stereo width, skip it.
   * Red: a problem to check (routing, a macro mapping, an automated rate).
   * Grey: in time, or nothing to correct.
5. Listen. Hold **Hold: bypass** to compare, and check a short export against a click or a kick.

The picture guide (`PDC Fixer Guide.pdf`) walks through the panel.

## What works well

* Live’s Auto Pan, Auto Filter and Shifter, synced, are linked automatically. Their correction follows tempo changes, including during an export.
* The correction holds in exports, Freeze and Bounce Track in Place, after saving and reopening, and with your own automation on the linked control.
* Groups, nested racks, buses, sends, Pre FX and Post FX taps and “Audio To” another track are followed.
* Large Sets: tested up to 500 tracks without making Live lag.

## Limits

* **Plug-ins.** PDC Fixer can only move a plug-in that exposes a phase or offset control to Live. Some keep their own clock and expose nothing, so they can’t be corrected this way. A phase control that moves in whole degrees gets the nearest step, so it can be off by up to half a step (about 2 ms on a one-bar cycle at 150 BPM). A plug-in’s phase also doesn’t follow tempo changes during an export.
* **Auto Filter at a tempo change.** Right after the tempo changes, Auto Filter can run early for the rest of one sweep, then it lines up again.
* **Tempo changes in general.** Right at the change, Auto Pan and Shifter can be off by a few ms for a fraction of a beat.
* **Don’t automate the LFO rate of a linked device.** The correction is worked out for the rate PDC Fixer last read. The row turns red (“rate automated”) when this happens.
* **Feedback loops.** A synced device inside a send loop between returns is linked but held and shown in red. Check it by ear.
* **Offset automation near 0°.** Automating the linked offset itself works, but a jump to just above 0° can lose the correction briefly.
* Up to 32 corrected devices per Set. Use unique track names. Press ↻ after big changes to the Set.

Tested on macOS with Live 12.4.17 and the Live 13 beta. Windows reports are welcome.

## License

Public domain ([The Unlicense](LICENSE)). Use it however you like, no credit needed.
