import { syncBeats } from '../../lib/engine/beat-sync';
import { gridOf } from '../../lib/engine/grid';
import { DeckPerformance } from './DeckPerformance';
import { encodeWav } from '../../lib/engine/set-export';
import { ChordInstrument } from './ChordInstrument';
import { memo, useEffect, useMemo, useRef, useState, type ReactNode, type Dispatch, type SetStateAction } from 'react';
import { useAppStore } from '../../state/store';
import { replaceVocals, separateStems, vocalMatch, type Stems } from '../../lib/engine/stems';
import type { TrackChart } from '../../workers/track-chart.worker';
import { Window } from '../chrome';

type Id = 'A' | 'B';
type StemAction = 'Original' | 'Instrumental' | 'Vocals only' | 'Vocal swap' | 'Download vocals';

interface Display {
  title: string;
  bpm: number | null;
  chord: string;
  position: number;
  chart: TrackChart | null;
}

export function DeckWorkspace({ center }: { center: ReactNode }) {
  const stems = useRef(new Map<string, Stems>());
  const [decks, setDecks] = useState<Partial<Record<Id, Display>>>({});
  return (
    <>
      <section className="performance-display" aria-label="Dual deck display">
        <h2>Deck Monitor</h2>
        {(['A', 'B'] as const).map((id) => {
          const deck = decks[id];
          return (
            <div className={'display-track display-' + id.toLowerCase()} key={id}>
              <div className="display-meta">
                <strong>{id}</strong><span>{deck?.title ?? 'No track loaded'}</span>
                <span>{deck?.bpm ? deck.bpm.toFixed(1) + ' BPM' : '— BPM'}</span>
                <span>{deck?.chord ?? '—'}</span>
                <span>{stamp(deck?.position ?? 0)}</span>
              </div>
              <Waveform chart={deck?.chart ?? null} position={deck?.position ?? 0} compact />
            </div>
          );
        })}
      </section>
      <div className="controller-grid mb-5">
        <WaveDeck id="A" cache={stems.current} onDisplay={setDecks} />
        {center}
        <WaveDeck id="B" cache={stems.current} onDisplay={setDecks} />
      </div>
    </>
  );
}

const WaveDeck = memo(function WaveDeck({ id, cache, onDisplay }: { id: Id; cache: Map<string, Stems>;
  onDisplay: Dispatch<SetStateAction<Partial<Record<Id, Display>>>> }) {
  const { engine, files, analyses, ensureEngine, autodj, autodjSnap } = useAppStore();
  const deck = engine?.deck(id);
  const other = engine?.deck(id === 'A' ? 'B' : 'A');
  const [state, setState] = useState({ key: '', otherKey: '', time: 0, playing: false });
  const [chart, setChart] = useState<{ key: string; data: TrackChart } | null>(null);
  const [chartError, setChartError] = useState('');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [preparingStems, setPreparingStems] = useState(false);
  const chordStrip = useRef<HTMLDivElement>(null);
  const [loopBeats, setLoopBeats] = useState(4);
  const [pads, setPads] = useState<Record<string, (number | null)[]>>({});
  const [jogPreview, setJogPreview] = useState<number | null>(null);
  const jog = useRef<{ x: number; start: number } | null>(null);
  const [cue, setCue] = useState({ key: '', start: 0, end: null as number | null });
  const [mode, setMode] = useState({ key: '', value: 'Original' });
  const analysis = analyses[state.key];
  const donor = analyses[state.otherKey];
  const file = files.find(({ fileKey }) => fileKey === state.key);
  const currentChart = chart?.key === state.key ? chart.data : null;
  const duration = currentChart?.duration ?? analysis?.durationSec ?? 0;
  const currentChord = currentChart?.chords.find(({ start, end }) => state.time >= start && state.time < end);
  const activeCue = cue.key === state.key ? cue : { start: 0, end: null };
  const automatic = Boolean(autodjSnap && autodjSnap.state !== 'idle');
  const chordSource = useMemo(() => {
    if (!deck || !analysis?.beatIntervalSec || !currentChart?.chords.some(({ label }) => label !== '—')) return undefined;
    return {
      deck, fileKey: analysis.fileKey, chords: currentChart.chords, beatSeconds: analysis.beatIntervalSec,
      firstBeat: (analysis.firstDownbeatSec ?? 0) + (analysis.manualOverrides?.gridNudgeBeats ?? 0) * analysis.beatIntervalSec,
    };
  }, [deck, analysis, currentChart]);

  const tempo = analysis?.bpm;
  const otherBpm = donor?.bpm;
  const deckGrid = analysis ? gridOf(analysis) : null;
  const referenceGrid = donor ? gridOf(donor) : null;
  const effectiveBpm = tempo ? tempo * (deck && engine ? deck.timeline.rateAt(engine.ctx.currentTime) || 1 : 1) : null;
  const chordProgress = currentChord ? (state.time - currentChord.start) / (currentChord.end - currentChord.start) : 0;

  useEffect(() => {
    const row = chordStrip.current;
    const active = row?.querySelector<HTMLElement>('[aria-current="true"]');
    if (!row || !active) return;
    const view = row.getBoundingClientRect();
    const tile = active.getBoundingClientRect();
    if (tile.left < view.left || tile.right > view.right) {
      row.scrollLeft += tile.left + tile.width / 2 - view.left - view.width / 2;
    }
  }, [currentChord]);
  const syncRate = tempo && otherBpm && engine && other
    ? otherBpm * (other.timeline.rateAt(engine.ctx.currentTime) || 1) / tempo : 0;

  useEffect(() => {
    if (!analysis) return;
    const bpm = analysis.bpm && engine && deck
      ? analysis.bpm * (deck.timeline.rateAt(engine.ctx.currentTime) || 1) : analysis.bpm;
    onDisplay((previous) => ({ ...previous, [id]: {
      title: analysis.tags.title, bpm, chord: currentChord?.label ?? '—', chart: currentChart, position: state.time,
    } }));
  }, [analysis, currentChart, currentChord, deck, engine, id, onDisplay, state.time]);

  useEffect(() => {
    if (!deck) return;
    const refresh = () => {
      const key = deck.loaded?.fileKey ?? '';
      const time = Math.max(0, Math.min(deck.expectedTrackTime ?? 0, deck.durationSec));
      if (deck.isPlaying && (time >= deck.durationSec || (
        !automatic && cue.key === key && cue.end !== null && time >= cue.end
      ))) deck.pause();
      setState({ key, otherKey: other?.loaded?.fileKey ?? '', time, playing: deck.isPlaying });
    };
    refresh();
    const timer = window.setInterval(refresh, 100);
    return () => window.clearInterval(timer);
  }, [deck, other, cue, automatic]);

  useEffect(() => {
    if (!file || !analysis) return;
    const worker = new Worker(new URL('../../workers/track-chart.worker.ts', import.meta.url), { type: 'module' });
    let cancelled = false;
    setChartError('');
    worker.onmessage = ({ data }: MessageEvent<TrackChart>) => setChart({ key: file.fileKey, data });
    worker.onerror = () => setChartError('Waveform analysis failed.');
    async function prepare() {
      const ctx = new OfflineAudioContext(1, 1, 44100);
      const audio = await ctx.decodeAudioData(await (await file!.handle.getFile()).arrayBuffer());
      if (cancelled) return;
      const samples = audio.getChannelData(0).slice();
      if (audio.numberOfChannels > 1) {
        const right = audio.getChannelData(1);
        for (let i = 0; i < samples.length; i++) samples[i] = (samples[i] + right[i]) / 2;
      }
      worker.postMessage({ samples, rate: audio.sampleRate, bar: (analysis?.beatIntervalSec ?? 0.5) * 4 }, [samples.buffer]);
    }
    void prepare().catch(() => { if (!cancelled) setChartError('Could not read audio for the waveform.'); });
    return () => { cancelled = true; worker.terminate(); };
  }, [file, analysis]);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setStatus('');
    try {
      await action();
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Deck operation failed.');
    } finally {
      setBusy(false);
    }
  }

  function cueAt(position: number, play = true) {
    if (busy) return;
    if (automatic) autodj?.stop();
    deck?.seek(position, play);
  }

  async function load(key: string) {
    if (automatic) autodj?.stop();
    if (!key) {
      deck?.pause();
      return;
    }
    const entry = files.find(({ fileKey }) => fileKey === key);
    if (!entry || !analyses[key]) return;
    const active = await ensureEngine();
    const target = active.deck(id);
    const audio = await active.decode(await entry.handle.getFile());
    const { title, artist } = analyses[key].tags;
    await target.load(audio, { fileKey: key, title, artist });
    target.eq.reset();
    setMode({ key, value: 'Original' });
    setCue({ key, start: 0, end: null });
    target.playAt({ trackTime: 0 });
  }

  async function prepareStemMode(kind: StemAction) {
    if (preparingStems || busy) return;
    setPreparingStems(true);
    setStatus('');
    try {
      await apply(kind);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Could not prepare stems.');
    } finally {
      setPreparingStems(false);
    }
  }

  async function apply(kind: StemAction) {
    if (!deck?.loaded || !engine || !file || !analysis) return;
    const meta = deck.loaded;
    const decode = async (entry: typeof file) => engine.decode(await entry!.handle.getFile());
    async function stems(key: string, entry: NonNullable<typeof file>) {
      const saved = cache.get(key);
      if (saved) return saved;
      const result = await separateStems(await decode(entry));
      cache.set(key, result);
      return result;
    }
    const match = donor ? vocalMatch(analysis, donor) : null;
    let audio: AudioBuffer;
    if (kind === 'Original') audio = await decode(file);
    else {
      setStatus('Preparing vocals in the background. You can keep playing while Demucs runs.');
      const backing = await stems(state.key, file);
      if (kind === 'Download vocals') {
        const url = URL.createObjectURL(encodeWav(backing.vocals));
        const link = document.createElement('a');
        link.href = url;
        const name = analysis.tags.title.replace(/[<>:"/\|?*]/g, '-').trim() || 'track';
        link.download = name + ' - vocals.wav';
        link.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
        setStatus('Vocals WAV ready to download.');
        return;
      }
      audio = kind === 'Vocals only' ? backing.vocals : backing.instrumental;
      if (kind === 'Vocal swap') {
        const source = files.find(({ fileKey }) => fileKey === state.otherKey);
        if (!source || !donor || match === null) throw new Error('Load a compatible vocal donor on the other deck.');
        const voice = await stems(state.otherKey, source);
        audio = await replaceVocals(audio, voice.vocals, match, analysis.firstDownbeatSec ?? 0, donor.firstDownbeatSec ?? 0);
      }
    }
    if (deck.loaded !== meta || useAppStore.getState().autodjSnap?.state === 'scheduled' ||
      useAppStore.getState().autodjSnap?.state === 'playing') throw new Error('Stems are ready. Return to this track in manual mode to apply them.');
    const time = Math.max(0, Math.min(deck.expectedTrackTime ?? 0, audio.duration));
    const wasPlaying = deck.isPlaying && time < audio.duration - 0.02;
    const rate = deck.timeline.rateAt(engine.ctx.currentTime) || 1;
    const loop = deck.loop;
    setBusy(true);
    try {
      await deck.load(audio, meta);
      if (wasPlaying) {
        deck.playAt({ trackTime: time, rate });
        if (loop && loop.end <= audio.duration) deck.startLoop(loop.start, loop.end, time, rate);
      } else deck.seek(time, false);
    } finally {
      setBusy(false);
    }
    setMode({ key: state.key, value: kind });
    setStatus(kind === 'Vocal swap' ? 'Replacement vocals are playing on this deck. Pause the donor deck to hear the swap alone.' : kind + ' loaded.');
  }

  const rate = analysis && donor && donor.fileKey !== analysis.fileKey ? vocalMatch(analysis, donor) : null;
  const shownMode = mode.key === state.key ? mode.value : 'Original';

  return (
    <Window title={'Deck ' + id} variant={id === 'A' ? 'active' : 'secondary'} icon="graphic_eq" className={"controller-deck controller-deck-" + id.toLowerCase()}>
      <div className="grid gap-3 p-4">
        <select aria-label={'Load and play deck ' + id} className="studio-control w-full" value={state.key}
          disabled={busy} onChange={(event) => { const key = event.target.value; void run(() => load(key)); }}>
          <option value="" disabled>Choose a track</option>
          {files.filter(({ fileKey }) => analyses[fileKey]).map(({ fileKey }) => (
            <option value={fileKey} key={fileKey}>{analyses[fileKey].tags.title}</option>
          ))}
        </select>
        <div className={'track-scope deck-' + id.toLowerCase()}>
          <Waveform chart={currentChart} position={state.time} cue={activeCue} onSeek={cueAt} />
          <span className="scope-caption">{chartError || (currentChart ? '' : file ? 'Analyzing waveform and chords…' : 'Load a track to see its waveform')}</span>
        </div>
        <input type="range" min={0} max={duration || 1} step="0.01" value={Math.min(state.time, duration)}
          aria-label={'Seek deck ' + id} disabled={!duration || busy} onChange={(event) => cueAt(Number(event.target.value))} />
        <div className="flex justify-between gap-2 font-label text-xs text-slate-300">
          <span>{stamp(state.time)} / {stamp(duration)}</span>
          <span>{analysis?.keyName ?? '—'} · Chord {currentChord?.label ?? '—'}</span>
        </div>
        <div className="deck-transport-actions">
          <button type="button" className="studio-control deck-play" disabled={!file || busy} onClick={() => {
            if (state.playing) {
              if (automatic) autodj?.stop();
              else deck?.pause();
            } else {
              const end = activeCue.end ?? deck?.durationSec ?? duration;
              cueAt(state.time >= end - 0.05 ? activeCue.start : state.time);
            }
          }}>{state.playing ? 'Pause' : 'Play'}</button>
          <button type="button" className="studio-control" disabled={!file || busy}
            onClick={() => setCue({ key: state.key, start: state.time, end: activeCue.end && activeCue.end > state.time ? activeCue.end : null })}>Set in</button>
          <button type="button" className="studio-control" disabled={!file || busy || state.time <= activeCue.start}
            onClick={() => setCue({ key: state.key, start: activeCue.start, end: state.time })}>Set out</button>
          <button type="button" className="studio-control" disabled={!file || busy} onClick={() => cueAt(activeCue.start)}>Play from in</button>
          <button type="button" className="studio-control" disabled={!file || busy} onClick={() => {
            if (automatic) autodj?.stop();
            deck?.seek(activeCue.start, false);
          }}>Exit</button>
          {activeCue.end !== null && <button type="button" className="studio-control"
            onClick={() => setCue({ key: state.key, start: activeCue.start, end: null })}>Clear out</button>}
        </div>
        {currentChart && (
          <div ref={chordStrip} className="chord-strip" aria-label={'Estimated chords deck ' + id}>
            {currentChart.chords.map(({ start, end, label }) => (
              <button type="button" key={start} style={{ flexGrow: end - start, flexBasis: Math.max(42, (end - start) * 14) }}
                aria-current={currentChord?.start === start ? true : undefined}
                className={currentChord?.start === start ? 'chord-current' : ''}
                title={label + ' · ' + stamp(start)} disabled={busy} onClick={() => cueAt(start)}>
                {label}
                {currentChord?.start === start && <span aria-hidden="true" className="chord-progress" style={{ width: (chordProgress * 100) + '%' }} />}
              </button>
            ))}
          </div>
        )}
        <DeckPerformance deck={deck} other={other} analysis={analysis} donor={donor} bpm={effectiveBpm ?? 120} automatic={automatic} />
        <ChordInstrument chord={currentChord?.label ?? '—'} bpm={effectiveBpm ?? 120} deck={id} source={chordSource} pitchShift={deck?.semitones ?? 0} />
        <div className="performance-tools">
          <label>Beats
            <select aria-label={'Loop beats deck ' + id} value={loopBeats}
              onChange={(event) => setLoopBeats(Number(event.target.value))}>
              {[1, 2, 4, 8, 16].map((beats) => <option key={beats}>{beats}</option>)}
            </select>
          </label>
          <button type="button" className="studio-control" disabled={automatic || !analysis?.beatIntervalSec || busy}
            aria-pressed={Boolean(deck?.loop)} onClick={() => {
              if (!deck || !analysis?.beatIntervalSec) return;
              if (deck.loop) {
                deck.stopLoop();
                return;
              }
              const beat = analysis.beatIntervalSec;
              const origin = analysis.firstDownbeatSec ?? 0;
              const start = origin + Math.floor((state.time - origin) / beat) * beat;
              const loopStart = Math.max(0, start);
              if (loopStart + loopBeats * beat > deck.durationSec) {
                setStatus('Choose an earlier point or a shorter loop.');
                return;
              }
              setStatus('');
              deck.startLoop(loopStart, loopStart + loopBeats * beat);
            }}>{deck?.loop ? 'Exit loop' : 'Beat loop'}</button>
          <button type="button" className="studio-control" disabled={automatic || !state.playing || busy || syncRate < 0.75 || syncRate > 1.3}
            onClick={() => {
              deck?.setRate(syncRate);
              setStatus('Tempo matched to deck ' + (id === 'A' ? 'B' : 'A') + '.');
            }}>Sync tempo</button>
          <button type="button" className="studio-control"
            disabled={automatic || busy || !deckGrid || !referenceGrid || !other?.isPlaying || Boolean(deck?.loop)}
            onClick={() => {
              if (!engine || !deck || !other || !deckGrid || !referenceGrid) return;
              const result = syncBeats(deck, other, deckGrid, referenceGrid, engine.ctx.currentTime);
              setStatus(result === null ? 'Could not align beats at these tempos.' : 'Tempo and beats aligned.');
            }}>Sync beats</button>
        </div>
        <div className="jog-zone">
          <div className="jog-wheel" aria-hidden="true"
            onPointerDown={(event) => {
              if (!duration || busy) return;
              event.currentTarget.setPointerCapture(event.pointerId);
              jog.current = { x: event.clientX, start: state.time };
            }}
            onPointerMove={(event) => {
              if (!jog.current) return;
              const offset = (event.clientX - jog.current.x) / 18;
              setJogPreview(Math.max(0, Math.min(duration, jog.current.start + offset)));
            }}
            onPointerCancel={() => { jog.current = null; setJogPreview(null); }}
            onPointerUp={(event) => {
              const drag = jog.current;
              jog.current = null;
              setJogPreview(null);
              if (drag && Math.abs(event.clientX - drag.x) > 2) cueAt(drag.start + (event.clientX - drag.x) / 18, state.playing);
            }}>
            <div className="jog-face" style={{ rotate: ((jogPreview ?? state.time) * 35 % 360) + 'deg' }} />
            <div className="jog-display">
              <span>{effectiveBpm ? effectiveBpm.toFixed(1) + ' BPM' : '— BPM'}</span>
              <strong>{stamp(jogPreview ?? state.time)}</strong>
              <span>{currentChord?.label ?? '—'}</span>
            </div>
          </div>
          <div className="jog-step">
            <button type="button" className="studio-control" disabled={!file || busy}
              onClick={() => cueAt(state.time - (analysis?.beatIntervalSec ?? .5) * 4, state.playing)}>−4 beats</button>
            <button type="button" className="studio-control" disabled={!file || busy}
              onClick={() => cueAt(state.time + (analysis?.beatIntervalSec ?? .5) * 4, state.playing)}>+4 beats</button>
          </div>
        </div>
        <div aria-label={'Hot cues deck ' + id} className="grid grid-cols-4 gap-2">
          {Array.from({ length: 8 }, (_, index) => {
            const point = pads[state.key]?.[index] ?? null;
            return (
              <button type="button" className="cue-pad" data-set={point !== null} key={index} disabled={!file || busy}
                aria-label={'Hot cue ' + (index + 1) + (point === null ? ', set' : ', jump to ' + stamp(point))}
                title="Click to set or jump. Hold Shift and click to replace."
                onClick={(event) => {
                  if (point !== null && !event.shiftKey) cueAt(point);
                  else setPads((all) => {
                    const points = [...(all[state.key] ?? Array<number | null>(8).fill(null))];
                    points[index] = state.time;
                    return { ...all, [state.key]: points };
                  });
                }}>
                <span>{index + 1}</span><strong>{point === null ? 'Set' : stamp(point)}</strong>
              </button>
            );
          })}
        </div>
        {file && (
          <details className="rounded border border-current/20 p-2">
            <summary className="cursor-pointer text-sm font-bold">Vocals · {shownMode}</summary>
            <div className="mt-2 flex flex-wrap gap-2">
              <button type="button" className="studio-control" disabled={busy || preparingStems || automatic || shownMode === 'Original'}
                onClick={() => void prepareStemMode('Original')}>Original</button>
              <button type="button" className="studio-control" disabled={busy || preparingStems || automatic || shownMode === 'Instrumental'}
                onClick={() => void prepareStemMode('Instrumental')}>Remove vocals</button>
              <button type="button" className="studio-control" disabled={busy || preparingStems || automatic || shownMode === 'Vocals only'}
                onClick={() => void prepareStemMode('Vocals only')}>Vocals only</button>
              <button type="button" className="studio-control" disabled={busy || preparingStems}
                onClick={() => void prepareStemMode('Download vocals')}>Download vocals WAV</button>
              <button type="button" className="studio-control" disabled={busy || preparingStems || automatic || rate === null}
                onClick={() => void prepareStemMode('Vocal swap')}>Use other deck’s vocals</button>
            </div>
            <p className="mt-2 text-xs text-slate-300">{automatic ? 'Stop Auto-Mix to edit stems.' :
              rate === null ? 'Load a track with a compatible key and tempo on the other deck.' :
              'Compatible keys and tempos. The swap aligns the detected downbeats.'}</p>
          </details>
        )}
        {status && <p role="status" className="text-sm">{status}</p>}
      </div>
    </Window>
  );
});
function stamp(seconds: number) {
  return Math.floor(seconds / 60) + ':' + String(Math.floor(seconds % 60)).padStart(2, '0');
}

function Waveform({ chart, position, cue, onSeek, compact = false }: { chart: TrackChart | null; position: number;
  cue?: { start: number; end: number | null }; onSeek?: (position: number) => void; compact?: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const ctx = canvas.current?.getContext('2d');
    if (!ctx) return;
    const width = ctx.canvas.width;
    const height = ctx.canvas.height;
    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = '#20314b';
    ctx.fillRect(0, height / 2, width, 1);
    if (!chart) return;
    const bin = width / chart.peaks.length;
    const color = getComputedStyle(ctx.canvas).color;
    for (const [i, value] of chart.peaks.entries()) {
      ctx.fillStyle = color;
      ctx.globalAlpha = i / chart.peaks.length < position / chart.duration ? 1 : 0.52;
      const amplitude = Math.max(1, Math.pow(value, 0.65) * height * 0.46);
      ctx.fillRect(i * bin, height / 2 - amplitude, Math.max(1, bin - 1), amplitude * 2);
    }
    ctx.globalAlpha = 1;
    for (const [time, marker] of [[cue?.start ?? null, '#84efab'], [cue?.end ?? null, '#ff929c'], [position, '#f4f9ff']] as const) {
      if (time === null) continue;
      ctx.fillStyle = marker;
      ctx.fillRect(Math.min(width - 2, width * time / chart.duration), 0, 2, height);
    }
  }, [chart, position, cue?.start, cue?.end]);
  return <canvas ref={canvas} width={720} height={compact ? 58 : 128} className={compact ? "block h-12 w-full" : "block h-32 w-full"} aria-hidden="true"
    onPointerDown={(event) => {
      if (!chart) return;
      const rect = event.currentTarget.getBoundingClientRect();
      onSeek?.((event.clientX - rect.left) / rect.width * chart.duration);
    }} />;
}
