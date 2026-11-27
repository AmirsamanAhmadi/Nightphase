import { useRef, useState } from 'react';
import { DRUM_LABEL, DRUM_NAMES, DrumKit } from '../../lib/engine/drums';
import type { Engine } from '../../lib/engine/engine';
import { useAppStore } from '../../state/store';

function nextBeat(engine: Engine): number {
  const { analyses, autodjSnap } = useAppStore.getState();
  const active = autodjSnap && autodjSnap.state !== 'idle' ? engine.deck(autodjSnap.activeDeck) : null;
  const deck = active?.isPlaying ? active : engine.decks.find((item) => item.isPlaying);
  const track = deck?.loaded && analyses[deck.loaded.fileKey];
  const now = engine.ctx.currentTime + .02;
  const position = deck?.timeline.trackTimeAt(now);
  if (!deck || !track || !track.beatIntervalSec || position == null) return now;
  const step = track.beatIntervalSec;
  const origin = (track.firstDownbeatSec ?? 0) + (track.manualOverrides?.gridNudgeBeats ?? 0) * step;
  const beat = origin + Math.ceil((position - origin) / step) * step;
  const rate = deck.timeline.rateAt(now);
  if (rate <= 0) return now;
  const boundary = deck.loop ? Math.min(deck.loop.end, beat) : beat;
  const time = now + Math.max(0, boundary - position) / rate;
  return boundary < deck.durationSec ? time : now;
}

export function SamplePads() {
  const kit = useRef<DrumKit | null>(null);
  const [gain, setGain] = useState(30);
  const [quantize, setQuantize] = useState(false);
  const [samples, setSamples] = useState<{ name: string; audio: AudioBuffer }[]>([]);
  const [status, setStatus] = useState('');
  const [loading, setLoading] = useState(false);

  async function run(action: (engine: Engine, bank: DrumKit, time: number) => void | Promise<void>) {
    try {
      const engine = await useAppStore.getState().ensureEngine();
      if (engine.ctx.state === 'suspended') await engine.ctx.resume();
      kit.current ??= new DrumKit(engine.ctx, engine.master);
      kit.current.setLevel(gain / 100);
      await action(engine, kit.current, quantize ? nextBeat(engine) : engine.ctx.currentTime);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Could not play the sample.');
    }
  }

  return (
    <section className="mixer-section" aria-label="Sampler">
      <h3 className="mixer-control-label">Sampler</h3>
      <div className="mixer-sampler-options">
        <label className="mixer-sampler-level">Level <input aria-label="Sampler level" type="range" min="0" max="100" value={gain} onChange={(event) => {
          const value = Number(event.target.value);
          setGain(value);
          kit.current?.setLevel(value / 100);
        }} /></label>
        <label><input type="checkbox" checked={quantize} onChange={(event) => setQuantize(event.target.checked)} /> Next beat</label>
        <label className="studio-control cursor-pointer">{loading ? 'Loading…' : 'Add sample'}
          <input aria-label="Add sample file" className="sr-only" type="file" accept="audio/*,.wav,.flac,.m4a"
            disabled={loading || samples.length >= 8} onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = '';
              if (!file) return;
              if (file.size > 16 * 1024 * 1024) { setStatus('Choose a sample under 16 MB.'); return; }
              setLoading(true);
              void run(async (engine) => {
                const audio = await engine.decode(file);
                setSamples((current) => [...current, { name: file.name, audio }]);
                setStatus(audio.duration > 15 ? 'Added the first 15 seconds.' : '');
              }).finally(() => setLoading(false));
            }} />
        </label>
      </div>
      <div className="mixer-sampler-pads" aria-label="Sampler pads">
        {DRUM_NAMES.map((drum) => (
          <button type="button" className="studio-control" key={drum} onClick={() => void run((_engine, bank, time) => bank.trigger(drum, time))}>
            {DRUM_LABEL[drum]}
          </button>
        ))}
        {samples.map(({ name, audio }, index) => (
          <div key={index} className="flex min-w-0">
            <button type="button" className="studio-control min-w-0 flex-1 truncate" title={name} onClick={() => void run((engine, bank, time) => {
              const source = engine.ctx.createBufferSource();
              source.buffer = audio;
              source.connect(bank.master);
              source.start(time, 0, Math.min(15, audio.duration));
              source.onended = () => source.disconnect();
            })}>{name}</button>
            <button type="button" aria-label={'Remove ' + name} className="px-1" onClick={() => setSamples((items) => items.filter((_, i) => i !== index))}>×</button>
          </div>
        ))}
      </div>
      {status && <p role="status" className="mt-2 text-sm">{status}</p>}
    </section>
  );
}
