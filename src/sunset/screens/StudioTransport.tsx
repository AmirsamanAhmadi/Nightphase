import type { EnergyDirection } from '../../lib/engine/selector';
import { PartyView } from './PartyView';
import { MixerChat } from './MixerChat';
import { Playlists } from './Playlists';
import { useState, type ReactNode } from 'react';
import { useAppStore } from '../../state/store';
import { ANALYSIS_VERSION } from '../../lib/analysis/types';
import { stockTracks } from '../../lib/engine/stock-tracks';

export function StudioTransport({ queue, onQueue, onCross, render, bars, energy }: {
  render: (controls: ReactNode, setBuilder: ReactNode) => ReactNode;
  queue: string[]; onQueue: (keys: string[]) => void; onCross: (value: number) => void; bars: number; energy: EnergyDirection;
}) {
  const { files, analyses, engine, autodj, autodjSnap, ensureAutoDJ, ensureBroadcast, broadcastSnap, setFiles, setLibraryStatus, mergeTags, setAnalysisStatus } = useAppStore();
  const [tempo, setTempo] = useState({ key: '', value: 100 });
  const [busy, setBusy] = useState(false);
  const [party, setParty] = useState(false);
  const [status, setStatus] = useState('');
  const current = autodjSnap?.currentKey;
  const playing = autodjSnap?.state === 'playing';
  const automatic = playing || autodjSnap?.state === 'scheduled';
  const ready = files.filter((file) => analyses[file.fileKey]);
  const activeIndex = current ? queue.indexOf(current) : -1;
  const nextOptions = [...queue.slice(activeIndex + 1), ...queue.slice(0, activeIndex + 1)]
    .filter((key) => key !== current)
    .flatMap((key) => ready.filter((file) => file.fileKey === key));
  const tempoKey = automatic ? current ?? '' : 'manual';

  function updateQueue(keys: string[]) {
    onQueue(keys);
    autodj?.setSequence(keys);
  }

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setStatus('');
    try {
      await action();
    } catch (error) {
      setStatus(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  }

  async function addStock() {
    const loaded = useAppStore.getState().files;
    if (loaded.filter(({ fileKey }) => fileKey.startsWith('stock-v1|')).length >= 3) return;
    const entries = stockTracks().flatMap(({ file, title, bpm, durationSec, major }) => {
      const fileKey = 'stock-v1|' + title;
      if (loaded.some((track) => track.fileKey === fileKey)) return [];
      const tags = { title, artist: 'Nightphase stock' };
      const track = { fileKey, name: title, path: title, imported: true,
        sizeBytes: file.size, handle: { getFile: async () => file } };
      mergeTags({ [fileKey]: tags });
      setAnalysisStatus(fileKey, 'done', {
        fileKey, path: title, tags, durationSec, bpm, beatIntervalSec: 60 / bpm,
        firstDownbeatSec: 0, gridConfidence: 1, camelot: { num: 8, letter: major ? 'B' : 'A' },
        keyName: major ? 'C major' : 'A minor', keyConfidence: 1, energy: 0.6, energyCurve: [],
        introEndSec: 8 * 60 / bpm, outroStartSec: durationSec - 8 * 60 / bpm, analysisVersion: ANALYSIS_VERSION,
      });
      return [track];
    });
    setFiles([...loaded, ...entries]);
    setLibraryStatus('ready');
    setStatus('Three stock tracks are ready to mix.');
  }

  async function startSet(keys: string[]) {
    if (keys.length < 2) throw new Error('Choose at least two tracks in your set.');
    const dj = await ensureAutoDJ();
    dj.transitionBars = bars;
    dj.energyDirection = energy;
    dj.setSequence(keys);
    await dj.start(keys[0]);
  }

  async function startDemo() {
    await addStock();
    const keys = useAppStore.getState().files.filter(({ fileKey }) => fileKey.startsWith('stock-v1|')).map(({ fileKey }) => fileKey);
    onQueue(keys);
    await startSet(keys);
    setStatus('Playing the built-in demo set.');
  }

  function shuffle() {
    const keys = [...queue];
    for (let i = keys.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [keys[i], keys[j]] = [keys[j], keys[i]];
    }
    if (keys.every((key, i) => key === queue[i])) keys.push(keys.shift()!);
    if (playing && current) {
      const next = keys.find((key) => key !== current && key !== autodjSnap.nextKey);
      if (next) {
        keys.splice(keys.indexOf(next), 1);
        keys.splice(keys.indexOf(current) + 1, 0, next);
      }
    }
    updateQueue(keys);
  }

  function changeTempo(requested: number) {
    if (!engine || (automatic && !playing)) throw new Error('Start playback or wait for the current blend to finish.');
    const value = Math.round(Math.min(116, Math.max(84, requested)));
    setTempo({ key: tempoKey, value });
    if (automatic) autodj?.setTempo(value / 100);
    else engine.decks.forEach((deck) => deck.setRate(value / 100));
    return value;
  }

  async function smoothSkip() {
    if (!playing || !autodj || !nextOptions.length) throw new Error('Smooth Skip needs a playing Auto-Mix and another queued track.');
    if (!autodj.snapshot.nextKey) autodj.overrideNext(nextOptions[0].fileKey);
    await autodj.forceTransition();
  }

  async function record(start: boolean) {
    if (start && (!window.MediaRecorder || !MediaRecorder.isTypeSupported('audio/webm;codecs=opus'))) {
      throw new Error('This browser cannot record WebM audio.');
    }
    if (!start && !broadcastSnap?.recording) throw new Error('No recording is running.');
    const recorder = await ensureBroadcast();
    if (start) recorder.startRecording();
    else recorder.stopRecording();
  }

  async function command(text: string): Promise<string> {
    const value = text.trim().toLowerCase().replace(/[.!?]+$/, '');
    if (/^(start recording|record|record the mix)$/.test(value)) {
      await record(true);
      return 'Recording the master output.';
    }
    if (/^(stop recording|save recording)$/.test(value)) {
      await record(false);
      return 'Finishing the recording. Your download will start shortly.';
    }
    if (/^(start|play)( (auto[ -]?mix|the mix))?$/.test(value)) {
      if (automatic) return 'Auto-Mix is already playing.';
      await startSet(queue);
      return 'Started Auto-Mix.';
    }
    if (/^stop( (auto[ -]?mix|the mix))?$/.test(value)) {
      if (automatic) autodj?.stop();
      else engine?.decks.forEach((deck) => deck.pause());
      return 'Stopped playback.';
    }
    if (/^(smooth )?skip( (this|the current) track)?$/.test(value)) {
      await smoothSkip();
      return 'Scheduled a short transition to the next track.';
    }
    if (/^(re)?shuffle( (the )?(queue|playlist|set))?$/.test(value)) {
      if (queue.length < 2) throw new Error('Add at least two tracks to shuffle.');
      shuffle();
      return 'Shuffled the set.';
    }
    const relative = /^(speed up|slow down)(?: (?:by )?(\d+)%?)?$/.exec(value);
    const absolute = /^(?:set )?(?:tempo|speed)(?: to)? (\d+)%?$/.exec(value);
    if (relative || absolute) {
      const previous = tempo.key === tempoKey ? tempo.value : 100;
      const target = absolute ? Number(absolute[1])
        : previous + (relative?.[1] === 'speed up' ? 1 : -1) * Number(relative?.[2] ?? 5);
      return 'Tempo set to ' + changeTempo(target) + '%.';
    }
    const next = /^(?:play |queue )(.+?)(?: next)?$/.exec(value);
    if (next) {
      if (!playing || !autodj) throw new Error('Start Auto-Mix or wait for the current transition to finish.');
      const matches = nextOptions.filter(({ fileKey }) => analyses[fileKey].tags.title.toLowerCase().includes(next[1]));
      if (matches.length !== 1) throw new Error(matches.length ? 'More than one track matched. Use a more specific title.' : 'No matching track in the current set.');
      const key = matches[0].fileKey;
      autodj.overrideNext(key);
      return 'Queued ' + analyses[key].tags.title + ' next.';
    }
    const crossfade = /^(?:crossfade|blend)(?: to)? ([ab])$/.exec(value);
    if (crossfade) {
      if (automatic || !engine) throw new Error('Load the manual decks and stop Auto-Mix before moving the crossfader.');
      onCross(crossfade[1] === 'a' ? 0 : 100);
      return 'Crossfader moved to deck ' + crossfade[1].toUpperCase() + '.';
    }
    return 'Try “start Auto-Mix”, “tempo 106%”, “shuffle”, “play [track] next”, “crossfade to B”, or “save recording”.';
  }

  return render(
    <section className="mixer-section" aria-label="Live controls">
      <div className="mixer-control-label flex items-center justify-between">
        <h3>Live controls</h3>
        {broadcastSnap?.recording && <span role="status" className="text-rose-300">● REC</span>}
      </div>
      <button type="button" className="studio-control mixer-autoplay"
        disabled={busy || (!automatic && queue.length < 2)}
        data-testid={automatic ? 'sunset-autodj-stop' : 'sunset-autodj-start'}
        onClick={() => {
          if (automatic) autodj?.stop();
          else void run(() => startSet(queue));
        }}>{automatic ? 'Stop Auto-Mix' : 'Start Auto-Mix'}</button>
      <div className="mixer-live-actions">
        <button type="button" className="studio-control" disabled={busy} aria-pressed={Boolean(broadcastSnap?.recording)}
          onClick={() => void run(() => record(!broadcastSnap?.recording))}>
          {broadcastSnap?.recording ? 'Save recording' : 'Record mix'}
        </button>
        <button type="button" className="studio-control" disabled={!engine} onClick={() => setParty(true)}>Party mode</button>
        <button type="button" className="studio-control" disabled={busy || automatic}
          onClick={() => void run(startDemo)}>Start demo mix</button>
        <button type="button" className="studio-control" disabled={!playing || !nextOptions.length || busy}
          onClick={() => void run(smoothSkip)}>Smooth skip</button>
      </div>
      <label className="grid gap-1 text-xs">
        <span className="flex justify-between"><span>Playback tempo</span><output>{tempo.key === tempoKey ? tempo.value : 100}%</output></span>
        <input type="range" min="84" max="116" value={tempo.key === tempoKey ? tempo.value : 100}
          aria-label="Active track tempo" disabled={automatic ? !playing : !engine}
          onChange={(e) => changeTempo(Number(e.target.value))} />
      </label>
      {status && <p role="status" className="text-xs text-slate-300">{status}</p>}
      {party && engine && <PartyView engine={engine} onClose={() => setParty(false)} />}
    </section>,
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="studio-control" disabled={queue.length < 2 || busy} onClick={shuffle}>Reshuffle</button>
        <button type="button" className="studio-control"
          disabled={busy || files.filter((file) => file.fileKey.startsWith('stock-v1|')).length >= 3}
          onClick={() => void run(addStock)}>Add stock tracks</button>
      </div>
      <Playlists queue={queue} onQueue={updateQueue} />
      <MixerChat command={command} />
      {ready.length > 0 && (
        <details className="rounded border border-current/20 p-2">
          <summary className="cursor-pointer text-sm font-bold">Choose and order set · {queue.length} tracks</summary>
          <ul className="mt-2 grid max-h-64 gap-1 overflow-auto">
            {[...queue, ...ready.map((f) => f.fileKey).filter((key) => !queue.includes(key))].map((key) => {
              const index = queue.indexOf(key);
              function move(delta: number) {
                const keys = [...queue];
                [keys[index], keys[index + delta]] = [keys[index + delta], keys[index]];
                updateQueue(keys);
              }
              return (
                <li key={key} className="flex items-center gap-2 p-1 text-sm">
                  <label className="flex flex-1 items-center gap-2">
                    <input type="checkbox" checked={index >= 0} onChange={(e) => updateQueue(e.target.checked
                      ? [...queue, key] : queue.filter((item) => item !== key))} />
                    {analyses[key].tags.title}
                  </label>
                  {index >= 0 && <>
                    <button type="button" aria-label={'Move up ' + analyses[key].tags.title} disabled={index === 0} onClick={() => move(-1)}>↑</button>
                    <button type="button" aria-label={'Move down ' + analyses[key].tags.title} disabled={index === queue.length - 1} onClick={() => move(1)}>↓</button>
                  </>}
                </li>
              );
            })}
          </ul>
        </details>
      )}
    </div>
  );
}
