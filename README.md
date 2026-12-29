# BeatFarmer Studio

BeatFarmer Studio is a browser sequencer for drums, chords and melody.
You can build a loop on your own or edit the same pattern in several windows on one computer.

![A one-bar pattern with four drum rows, C, Am and G chords, and five notes on the piano roll](docs/pattern.png)

## Run it

Use Node.js 25 and a browser with Web Audio and AudioWorklet. From the project folder, run

```sh
node server.mjs
```

Open the local URL printed in the terminal. The server picks a free port each time.
There are no packages to install or build steps. Press Ctrl+C to stop the server.
Restart it after editing files under `public/`, then open the new URL.

## Make a loop

On narrow screens, drag the numbered ruler above a grid to scroll sideways without editing the pattern.

1. Click **Play**. Tap a kick pad or drag across the hi-hat row to paint several hits. Press A, S, D or F to audition a row.
2. Pick a key and scale. Drag a chord onto the lane, then pull its right edge to hold it longer. Use **7th** to switch from triads to seventh chords.
3. Draw notes on the piano roll. Drag a note up or down to change pitch. Tap it to remove it. Use Ctrl+Z or Cmd+Z to undo a gesture.
4. Set the tempo, adjust swing or change the loop length from 1 to 32 bars. Try a different drum kit or mix the four rows independently.

**Shared jam** saves the pattern in `local.sqlite` beside the server. Open the same URL in another window to edit together. Wait for **Connected** before closing. Each window starts and stops playback independently.

**Solo** keeps a separate pattern in the current tab. Reloading clears it. To play chords with your own sound, select **Local sample**, choose a short audio file and set its root note. The file stays in the tab.

## Sounds

All built-in sounds are synthesized. This copy omits the Splice samples, their menu choices and the packed sound bank. The [Studio drum generator](public/studio.js) builds four stereo sounds from equations and seeded noise. The [audio engine](public/audio.js) supplies the other three kits and routes nine instrument choices to Chords and Melody.

## Wavetable

Open **Synth**, pick **Pad** and drag up or down on the waves. A preset plays a preview and turns on Melody if neither lane uses the synth. Select **Chords** to play the same patch on both lanes. Each lane keeps its own level.

![The Pad preset with its table, amplitude, position and filter envelopes](docs/synth.png)

Under **More controls**, drag a circle sideways to change a stage's time. Move the middle circle vertically to set sustain. Arrow keys do the same. Hold Shift for larger steps.

The [worklet](public/synth.js) interpolates 33 frames in each of six tables. It limits harmonics by octave. Every note has its own envelopes, LFO, stereo unison and resonant filter. The [display](public/wavetable.js) reads the same data. The left marker shows the starting position. The right marker tracks the most recent sounding note, even with reduced motion.

## How it works

- [Timing](public/model.js) uses 32 ticks per 4/4 bar. A tick is a 32nd note. Switching between 1/8, 1/16 and 1/32 changes the editing grid without moving existing events. Shortening the loop keeps later bars intact.
- [Playback](public/audio.js) checks the Web Audio clock every 20 ms and schedules about 90 ms ahead. Swing lengthens the first eighth of each beat and shortens the second.
- [The editor](public/editor.js) previews a drag and commits one change on release. [The client](public/app.js) keeps separate undo histories for Solo and Shared jam. It skips an undo if a peer has since edited the same fields.
- [The local server](server.mjs) checks a version stamp for each field in a shared edit. Independent edits can merge. A stale field or overlapping note in the same lane rejects the whole edit. The client retries queued edits while the tab stays open.

## Test it

Install Chrome or Chromium. If the browser is in a custom location, set `CHROME_PATH` to its executable. Run

```sh
node qa/run.mjs
```

The [runner](qa/run.mjs) runs one suite at a time. It writes screenshots and results to the ignored `evidence/` folder. Browser tests use temporary profiles and in-memory databases. The [playback check](qa/handoff.mjs) measures each lane after the edit preview falls silent. The [DSP tests](qa/dsp.mjs) measure tuning, spectra and envelopes. The [wavetable tests](qa/wavetable.mjs) check controls, shared playback and dense offline rendering.

See the [wavetable measurements](docs/wavetable-checks.md) for test conditions and results.

## Credits

BeatFarmer Studio was designed and directed by Mohamed Chalal and built with coding agents (Claude Code and Codex).
