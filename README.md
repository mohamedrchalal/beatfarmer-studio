# BeatFarmer Studio

BeatFarmer Studio is a browser sequencer for drums, chords and melody.
You can build a loop on your own or edit the same pattern in several windows on one computer.
The first [BeatFarmer](https://github.com/mohamedrchalal/BeatFarmer), from April 2016, was an eight-step drum grid with live sync.

![Eight bars in the song strip with bars 5 to 8 picked, above the drum grid, chord lane and piano roll](docs/pattern.png)

## Run it

Use Node.js 25 and a browser with Web Audio and AudioWorklet. From the project folder, run

```sh
node server.mjs
```

Open the local URL printed in the terminal. The server picks a free port each time.
There are no packages to install or build steps. Press Ctrl+C to stop the server.
Restart it after editing files under `public/`, then open the new URL.

## Make a beat

The first time you open it, four short steps take you from an empty grid to an eight-bar loop. Later it suggests one small lesson at a time, such as adding a fill or recording live. **Lessons** has all eight, and a switch to turn the suggestions off.

1. Click **New beat** for drums, chords and a melody in four bars, or pick one of eight grooves and build the rest yourself. **Undo** takes back the whole beat.
2. Pick bars in the **Song** strip by clicking or dragging across them. Click one colored clip to pick a single part of a bar.
3. Click **Duplicate**, then **Vary**. The copy is picked, so only the copy changes. **Repeat to end**, **Copy**, **Paste**, **Clear** and **Delete bars** work on the same bars. **Loop these** plays them alone. On a phone, some of these are under **More**.
4. Open **Drums**, **Chords** or **Melody** for ideas. An idea fills the picked bars, or the whole loop when none are picked.

Click **Record** to play a part live. After a four-count, A, S, D and F play the drums, 1 to 7 play the chords in the key and the bottom row of letters plays the melody. Notes snap to the grid. A whole take is one step to undo.

To edit by hand, tap a step or drag across several. Drag right on the piano roll to draw a longer note, pull a chord's right edge to resize it, or tap a note to remove it. Changing the key moves the melody with it. **Shortcuts** lists every key. On touch screens the squares are finger-sized, and the arrows above the grid turn to the next part of the song.

**Shared jam** saves the pattern in `local.sqlite` beside the server. Open the same URL in another window to edit together. Wait for **Connected** before closing. Each window starts and stops playback independently.

**Solo** keeps a separate pattern in the current tab. Reloading clears it. To play chords with your own sound, select **Use your own sample**, choose a short audio file and set its root note. The file stays in the tab.

## Sounds

All built-in sounds are synthesized, so there are no sample files. The [Studio drum generator](public/studio.js) builds four stereo sounds from equations and seeded noise. **Knock**, **Dust** and **Heavy** come from a [second generator](public/kits.js) with its own mix: EQ, saturation, three-band compression, a room and a limiter. The [audio engine](public/audio.js) supplies the other three kits and routes nine instrument choices to Chords and Melody.

## Wavetable

Open **Synth**, pick **Pad** and drag up or down on the waves. A preset plays a preview and turns on Melody if neither lane uses the synth. Select **Chords** to play the same patch on both lanes. Each lane keeps its own level.

![The Pad preset with its table, amplitude, position and filter envelopes](docs/synth.png)

Under **More controls**, drag a circle sideways to change a stage's time. Move the middle circle vertically to set sustain. Arrow keys do the same. Hold Shift for larger steps.

The [worklet](public/synth.js) interpolates 33 frames in each of six tables. It limits harmonics by octave. Every note has its own envelopes, LFO, stereo unison and resonant filter. The [display](public/wavetable.js) reads the same data. The left marker shows the starting position. The right marker tracks the most recent sounding note, even with reduced motion.

## Host it

The same client runs on a Cloudflare Worker with a D1 database. Every visitor gets a jam of their own, and **Copy link** lets others open it. They hear your beat first. The first time they change something, they choose between a copy of their own and editing together. In **Solo**, **Save as new jam** gives the pattern its own link. The site forgets a jam nobody has changed for 90 days.

```sh
node host/preview.mjs
```

This [builds](host/build.mjs) `dist/server/index.js` and runs it here, with SQLite in place of D1. To publish it, bind a D1 database as `DB`, apply the [migration](host/migrations/0002_jams.sql) and deploy that file. Put your own address in `site` at the top of the [build](host/build.mjs), so shared links show the [preview picture](public/preview.jpg). The [Worker](host/worker.mjs) and the local server share the same [edit rules](session.mjs).

## How it works

- [Timing](public/model.js) uses 32 ticks per 4/4 bar. A tick is a 32nd note. Switching between 1/8, 1/16 and 1/32 changes the editing grid without moving existing events. Shortening the loop keeps later bars intact.
- [Playback](public/audio.js) checks the Web Audio clock every 20 ms and schedules about 90 ms ahead. Swing lengthens the first eighth of each beat and shortens the second.
- [Bar tools](public/arrange.js) and [ideas](public/ideas.js) are plain functions that return one change to the pattern. The [song strip](public/song.js) picks the bars they work on. [Live play](public/live.js) records to the nearest step.
- [Lessons](public/lessons.js) point at the real controls and move on when you use them. Progress stays in the browser's local storage. A suggestion waits for 12 changes, two minutes and a pause in the work.
- [The editor](public/editor.js) previews a drag and commits one change on release. [The client](public/app.js) keeps separate undo histories for Solo and Shared jam. It skips an undo if a peer has since edited the same fields. If a peer's change to the same thing arrives first, you can keep theirs or use yours. If a new version is published while a jam is open, unsent edits wait in the tab until it reloads.
- [The local server](server.mjs) checks a version stamp for each field in a shared edit. Independent edits can merge. A stale field or overlapping note in the same lane rejects the whole edit. The client retries queued edits while the tab stays open, also after you have moved on to a new jam.

## Test it

Install Chrome or Chromium. If the browser is in a custom location, set `CHROME_PATH` to its executable. Run

```sh
node qa/run.mjs
```

The [runner](qa/run.mjs) runs one suite at a time. It writes screenshots and results to the ignored `evidence/` folder. Browser tests use temporary profiles and in-memory databases. The [playback check](qa/handoff.mjs) measures each lane after the edit preview falls silent. The [workflow test](qa/workflow.mjs) builds, extends and records a beat by mouse, keyboard and touch. The [lesson test](qa/lessons.mjs) takes every lesson at sizes down to 320 pixels wide. The [DSP tests](qa/dsp.mjs) measure tuning, spectra and envelopes. The [host test](qa/host.mjs) checks separate jams, shared links and simultaneous edits. The [guest test](qa/guest.mjs) opens someone else's link and settles two changes to the same setting. The [wavetable tests](qa/wavetable.mjs) check controls, shared playback and dense offline rendering.

See the [wavetable measurements](docs/wavetable-checks.md) for test conditions and results.

## Credits

The interface uses colors, type and spacing from the Chiaroscuro Telemetry design system. Its fonts are under the [SIL Open Font License](public/fonts/OFL.txt).

BeatFarmer Studio was designed and directed by Mohamed Chalal and built with coding agents (Claude Code and Codex).
