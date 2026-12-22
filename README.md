# PDC Helper 0.5.0

PDC Helper finds tempo-synced effects that run early because a plug-in ahead of them adds latency (a lookahead limiter, for example), and pulls them back in time by modulating their LFO offset or phase. It can also measure whether the correction really works. It doesn't change the timing information Live sends to other plug-ins.

PDC Helper is the new name of PDC Fixer.

## Quick start

1. Open a copy of your Live Set and keep Live’s Delay Compensation on.
2. Drag `PDC Helper 0.5.0.amxd` onto Main. Use one PDC Helper per Set. If the Set has a PDC Fixer in it, delete that one first. Links you made by hand need to be made again; automatic ones come back by themselves.
3. Wait for the first scan to finish before you export.
4. Click the summary, or open **Needs attention** in the menu.
   * Green: corrected.
   * Amber: early and not corrected yet. Select it and press **Link**.
   * Blue: a possible fix PDC Helper can’t confirm. Play, hold the **try** button, and press **Link it** only if the pulse lands in time. If it only changes stereo width, skip it.
   * Purple note: corrected as closely as the knob’s steps allow, with what’s left over (“1.1 ms late”).
   * Red: a problem to check (routing, a macro mapping, an automated rate).
   * Grey: in time, or nothing to correct.
5. Press **Test this** to measure a device, or listen: hold **Hold: bypass** to compare, and check a short export against a click or a kick.

The picture guide (`PDC Helper Guide.pdf`) walks through the panel.

## Test this

Select an effect that’s behind latency, press play in Live, and click **Test this**, then **Start test**. PDC Helper adds small helper devices (PDC Probes) around the effect, sends test noise through it for about 30 seconds, and removes them again. Then it tells you how early the effect runs without the correction and with it. If the knob you picked fixes it, click **Link it**.

* It works wherever an audio effect can sit: on audio, MIDI, group and return tracks, on Main, and inside racks, including racks in racks and Drum Rack pads.
* You won’t hear the noise. The probe after the effect blocks it, so the track is silent during the test (on a Drum Rack pad only that pad is, on Main the whole Set is). In a rack, a third probe after the rack does the same. Don’t edit, record, or switch the probes off until it’s done.
* The first test saves a file called `PDC Probe 0.5.0.amxd` next to PDC Helper. That’s the probe it loads. You can delete it; it’s written again when needed.
* It measures effects that change the level or the filtering in time with the beat, on audio. It can’t measure pitch effects such as Shifter, or latency that comes from an instrument or another track.
* If you have several versions of Live, keep only the one you’re testing in open. The probe then loads there. If it opens in another one anyway, the panel tells you what to do.
* Adding and removing the probes can show up in Live’s undo history.
* Test this was tried in Live 12.4.17 and the Live 13 beta (13.0b32), both on a Mac. It hasn’t been tried on Windows yet.

## What works well

* Live’s Auto Pan, Auto Filter and Shifter, synced, are linked automatically. Their correction follows tempo changes, including during an export.
* The correction holds in exports, Freeze and Bounce Track in Place, after saving and reopening, and with your own automation on the linked control.
* Groups, nested racks, buses, sends, Pre FX and Post FX taps and “Audio To” another track are followed.
* Large Sets: tested up to 500 tracks without making Live lag.

## Which effects to watch

An effect only needs correcting if it’s synced to the tempo and sits after something that adds latency. **Early only** in the menu lists the ones in your Set.

**Corrected automatically:** Auto Pan, Auto Filter and Shifter.

**Can run early, but can’t be corrected.** They have no control that shifts their timing, so they show in grey:

* Phaser-Flanger, Auto Shift and Corpus: their synced LFOs.
* Echo: its modulation LFO only. The echoes themselves are fine.
* Roar: its synced LFOs.
* Spectral Time: its synced retrigger.
* Beat Repeat: it follows the song position directly.

A knob called Phase on some of these only sets how far apart the left and right sides are, not when the movement happens.

**Nothing to do:** the Max for Live LFO, Shaper and Envelope Follower (Live already lines them up), and anything that isn’t synced.

**Third-party plug-ins:** watch volume shapers, trance gates, and synced filters and tremolos. If one gives Live a phase or offset control, PDC Helper may be able to correct it, and **Test this** will tell you. If not, it can only show that it’s early.

If an effect can’t be corrected:

1. Put it before the plug-in that adds the latency, if the sound allows.
2. Turn off lookahead, or use a low-latency mode, on the plug-in ahead of it.
3. Turn off its own LFO and move the same control with the Max for Live LFO device, which Live keeps in time.

## Limits

* **Plug-ins.** PDC Helper can only move a plug-in that exposes a phase or offset control to Live. Some keep their own clock and expose nothing, so they can’t be corrected this way. A phase control that moves in whole degrees gets the nearest step, so it can be off by up to half a step (about 2 ms on a one-bar cycle at 150 BPM). A plug-in’s phase also doesn’t follow tempo changes during an export.
* **Auto Filter at a tempo change.** Right after the tempo changes, Auto Filter can run early for the rest of one sweep, then it lines up again.
* **Tempo changes in general.** Right at the change, Auto Pan and Shifter can be off by a few ms for a fraction of a beat.
* **Don’t automate the LFO rate of a linked device.** The correction is worked out for the rate PDC Helper last read. The row turns red (“rate automated”) when this happens.
* **Feedback loops.** A synced device inside a send loop between returns is linked but held and shown in red. Check it by ear.
* **Offset automation near 0°.** Automating the linked offset itself works, but a jump to just above 0° can lose the correction briefly.
* Up to 32 corrected devices per Set. Use unique track names. Press ↻ after big changes to the Set.

Tested on macOS with Live 12.4.17 and the Live 13 beta (13.0b32). Windows reports are welcome.

## License

Public domain ([The Unlicense](LICENSE)). Use it however you like, no credit needed.
