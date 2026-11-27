# Nightphase

Nightphase is a local browser DJ studio. Mix on two decks, build an automatic set, separate vocals, and play instruments that follow a track's chords and tempo.

![Nightphase Mix Studio with two loaded decks, waveforms, jog wheels, and the central mixer](docs/screenshots/mixer.webp)

## Get started

Use desktop Chrome and Node.js 20.19+ or 22.12+. CI uses Node.js 24.

```sh
git clone https://github.com/AmirsamanAhmadi/Nightphase.git
cd Nightphase
npm ci --ignore-scripts
npm run dev
```

Open [Nightphase on localhost](http://localhost:5173/sunset.html). Click **Start demo mix** in the center mixer to try the built-in tracks, or open **Library** to add your own audio.

## Library and imports

![Nightphase Library showing online imports, YouTube search, and searchable tracks](docs/screenshots/library.webp)

| Source | How to use it |
| --- | --- |
| Local audio files | **Add audio files** saves copies to this browser. **Choose Folder** indexes a folder in place. Use **Resume Library** to reopen a folder when Chrome needs permission. |
| YouTube and SoundCloud | Paste individual track links into **Import to mixer**, one per line. Install [yt-dlp](https://github.com/yt-dlp/yt-dlp) first. On Windows, use `winget install --id yt-dlp.yt-dlp -e`. |
| Spotify | Paste a Spotify track link to look up its title and find a separate audio source. |
| YouTube search and preview | Search on YouTube or paste a video link to preview it in the app. In-app search results use an optional YouTube Data API v3 key stored in the current tab session. |

Imports and completed analysis restore automatically in the same Chrome profile and at the same app address. Successful batch imports are kept even if a link fails. Search the library by title, artist, key, or BPM.

## Mix and perform

- **Manual decks** — Load a track on each deck, click its waveform to seek, or drag the jog wheel to scrub. Set in and out points, use eight hot-cue pads per deck, and loop 1–16 beats. **Sync tempo** matches speed. **Sync beats** also aligns the beat phase.
- **Live controls** — The center mixer holds crossfader shortcuts, master volume, speaker mute, Auto-Mix, Smooth Skip, recording, and Party mode. Its sampler has six drum sounds and supports up to eight local sample clips for the current mixer session. Enable **Next beat** to sync sample starts.
- **Deck FX & key** — Use filters, beat-timed echo, reverb, pitch shift, and key matching for tracks in the same major or minor mode.
- **Play the chord** — See estimated chord regions and play their notes with piano, guitar, electric piano, organ, bells, synth pad, or sub bass. **Follow track** plays the estimated chord on each beat, including through tempo changes and loops. Manual chord selection is available on each deck.
- **Vocals** — Remove or isolate vocals, download a vocal stem as WAV, or use vocals from a compatible track on the other deck. Run the local server with [uv](https://docs.astral.sh/uv/getting-started/installation/) on your PATH. The first separation downloads Demucs and its model.

## Build, save, and export a set

![Mix Workspace with Set Builder, Mix Settings, Live Queue, and Transition History tabs](docs/screenshots/mix-workspace.webp)

| Workspace tab | What it controls |
| --- | --- |
| Set Builder | Choose, reorder, or shuffle tracks. Save named playlists, reload the last playlist, or use Mixer Chat for local commands such as `speed up 5%` and `smooth skip`. |
| Mix Settings | Set blend length and export the ordered set as a stereo WAV, up to 30 minutes. |
| Live Queue | See the current and upcoming tracks, transition timing, and select what plays next. |
| Transition History | Review scheduled blends and add stars or notes. |

**Record mix** captures the live master output, including deck effects, vocal edits, sampler hits, and chord playing. **Save recording** downloads a WebM audio file. Use **Export DJ set** for an offline render of the tracks in Set Builder order.

## Development and storage

- [Main studio](http://localhost:5173/sunset.html) is the Nightphase UI. The [debug lab](http://localhost:5173/) includes audio diagnostics and the optional [Discord broadcast bot](bot/README.md).
- Run `npm run build` to type-check and bundle the app, then `npm run preview` to serve it on port 4173. The dev and preview addresses have separate browser libraries.
- Online import and vocal separation use the local Vite server. The track library and saved playlists use IndexedDB. Clearing site data removes the browser's saved copies.
- In Chrome's console, run `await window.__automixSelfTest()` to check analysis. Expect roughly 123.93 BPM and A minor (Camelot 8A).
- See [AGENTS.md](AGENTS.md#checks) for the full checks and [CONTRIBUTING.md](CONTRIBUTING.md) for contribution guidance.

## Credits and license

Nightphase builds on [AutoMix by David Finnegan](https://github.com/heydavidf/automix). Its offline set renderer draws inspiration from the continuous-set workflow in [saksham-45/automix](https://github.com/saksham-45/automix). Beat/key analysis uses [Essentia.js](https://github.com/MTG/essentia.js), deck time-stretch uses [Signalsmith Stretch](https://github.com/Signalsmith-Audio/signalsmith-stretch), and stem separation uses [Demucs](https://github.com/facebookresearch/demucs).

Licensed under AGPL-3.0. See [LICENSE](LICENSE) and [NOTICE](NOTICE) for license and attribution details.
