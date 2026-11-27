# Nightphase interface

Nightphase is a desktop-first browser DJ studio. The main UI runs at `/sunset.html`, with the shared-engine debug lab at `/`.

## Mix Studio

- The dual-deck monitor shows both waveforms, effective BPM, playheads, and estimated chords.
- The two deck panels put track selection, waveform seeking, and playback above the jog wheels and performance pads. Each deck has its own loops, effects, key, chord, and vocal controls.
- The central mixer holds EQ, crossfader, master output, live transport, recording, and sampler. Speaker mute controls the monitor output while the master remains available to the recorder.
- The Mix Workspace consolidates Set Builder, Mix Settings, Live Queue, and Transition History into four tabs. Set Builder owns the track order. Live Queue owns the choice of the next track. The center mixer owns Smooth Skip.
- The deck panels stack at narrow widths. The center mixer moves above them on phones.

## Library

Put file and link imports above the track list. Keep search, sorting, analysis state, and deck-loading controls near the track rows. Browser-stored imports and linked folders have different lifecycles, so use the labels **Add audio files** and **Choose Folder** consistently.

## Implementation

- Shared deck, analysis, and audio routing logic belongs in `src/lib`.
- The product layout and Tailwind-based styles live in `src/sunset`. The debug lab has its own UI.
- Use cyan and warm orange to distinguish decks, consistent controls for the same action, and visible states for playing, recording, loading, and disabled actions.
- Capture documentation screenshots from the running app with the built-in stock tracks.
