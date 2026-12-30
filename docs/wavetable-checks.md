# Wavetable checks

Run `node qa/run.mjs` to repeat the seven app suites, two synth suites and the screenshots. All ten passed in sequence on Windows with Node 25 and headless Chrome. Times vary with machine load. Nobody listened to the output. These are signal measurements and browser interactions.

## Pattern playback

A steady A4 measured 440.00 Hz. A five-note chord and a melody note began on the same sample of the worklet schedule. With swing at 40%, four ticks lasted 300 ms at 120 BPM and 200 ms at 180 BPM. The chord bus peaked at 0.276 and fell to zero when muted. The melody continued.

## Waveforms and aliasing

The [engine](../public/synth.js) builds six tables with 33 frames of 2,048 samples. The four octave bands retain at most 64, 32, 16 and 8 harmonics. Interpolation across frame boundaries differed by at most 0.000002 at one millionth of a frame on either side.

[Offline tests](../qa/dsp.mjs) rendered each table at 48 kHz with one voice, a fixed 83% position and no modulation. Each analysis window contained an integer number of cycles. Subtracting the permitted harmonics leaves an upper bound on non-harmonic alias energy, including numerical noise. This does not cover every modulated patch.

| Test tone | Worst residual across six tables, relative to signal RMS |
| --- | ---: |
| 530.27 Hz | -97.7 dB |
| 987.30 Hz | -95.7 dB |
| 1,051.76 Hz | -105.1 dB |

## Presets

Each preset played A3 for one second. The power centroid uses a Hann window from 20 to 105 ms. Levels are 10 ms RMS windows relative to that preset's loudest window.

| Preset | Centroid | At 50 ms | At 500 ms | 200 ms after release |
| --- | ---: | ---: | ---: | ---: |
| Bass | 317 Hz | 94% | 92% | 0% |
| Keys | 497 Hz | 93% | 31% | 10% |
| Pad | 746 Hz | 5% | 31% | 39% |
| Lead | 1,225 Hz | 60% | 38% | 0% |
| Pluck | 1,923 Hz | 93% | 0% | 0% |

## Controls

The display samples the same table as the audio thread. The worklet reports the current frame of the latest note. In reduced motion the right marker tracks modulation while the selected curve stays still. The amplitude, position and filter plots each have three draggable handles. The middle one controls both decay and sustain.

The [browser test](../qa/wavetable.mjs) measured 29 synth controls at least 44 by 44 CSS pixels at both 1440 and 375 pixels. Choosing Pad and dragging the table took 451 ms with automated mouse input and 495 ms with emulated touch. The tests also exercised arrow keys and one-step undo. No first-time user or physical phone was tested.

On the earlier one-page layout, a separate reviewer inspected the full pattern and expanded synth captures at both widths. They found the controls legible and flagged that horizontal scrolling was hard to discover on the narrow grids. In a follow-up touch test, each numbered ruler scrolled 110 CSS pixels without changing the pattern or undo history. All nine envelope handles accepted input at all four corners of their 44 by 44 pixel targets.

## Load and transitions

Chrome rendered eight seconds in 251.6 ms, about 32 times real time, including worklet node creation. At 180 BPM a five-note chord and three melody notes retriggered every eighth note, with five unison voices per pitch. After 512 startup samples, neither channel had a silent or non-finite block across 2,996 blocks of 128 samples. Output peaks were 0.503 and 0.476. This offline test cannot detect hardware dropouts.

Across five presets and three gate lengths, the largest extra sample change at release or retrigger was 0.00081 after subtracting the continuing waveform's slope. A forced stop fades over 8 ms. These checks cannot establish audible quality.

## Shared patterns

Two Chrome windows merged an offline position edit with a cutoff edit. Their offline stereo renders matched byte for byte. A synthetic old snapshot kept odd-tick events, durations and deletion stamps while dropping the four retired fields and their stamps.
