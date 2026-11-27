import { followChords, type ChordFollowSource } from '../../lib/engine/chord-follow';
import { useEffect, useState } from 'react';
import { useAppStore } from '../../state/store';

const noteNames = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];

interface Voice {
  label: string;
  wave: OscillatorType;
  cutoff: number;
  attack: number;
  decayBeats: number;
  transposition: number;
  spacing?: number;
}

const voices = {
  piano: { label: 'Piano', wave: 'triangle', cutoff: 3300, attack: .008, decayBeats: 2, transposition: 0 },
  guitar: { label: 'Guitar', wave: 'sawtooth', cutoff: 1550, attack: .005, decayBeats: 1.35, transposition: 0, spacing: .026 },
  electric: { label: 'Electric piano', wave: 'sine', cutoff: 2600, attack: .014, decayBeats: 2.8, transposition: 0 },
  organ: { label: 'Organ', wave: 'square', cutoff: 1900, attack: .035, decayBeats: 3.6, transposition: 0 },
  bells: { label: 'Bells', wave: 'sine', cutoff: 6200, attack: .004, decayBeats: 2.6, transposition: 12 },
  pad: { label: 'Synth pad', wave: 'triangle', cutoff: 1150, attack: .22, decayBeats: 4, transposition: 0 },
  bass: { label: 'Sub bass', wave: 'sine', cutoff: 700, attack: .035, decayBeats: 1.5, transposition: -24 },
} satisfies Record<string, Voice>;

type Instrument = keyof typeof voices;

function chordNotes(label: string): number[] {
  const minor = label.endsWith('m');
  const root = noteNames.indexOf(minor ? label.slice(0, -1) : label);
  return root < 0 ? [] : [60 + root, 60 + root + (minor ? 3 : 4), 67 + root, 72 + root];
}

function synthesize(ctx: AudioContext, master: AudioNode, pitches: number[], instrument: Instrument,
  start: number, beat: number, mode: 'manual' | 'arpeggio' | 'follow'): () => void {
  const preset: Voice = voices[instrument];
  const stops: (() => void)[] = [];
  pitches.forEach((pitch, index) => {
    const t = start + index * (mode === 'arpeggio' ? beat / 2 : preset.spacing ?? 0);
    const tail = Math.min(3, beat * Math.min(preset.decayBeats, mode === 'follow' ? .85 : Infinity));
    const attack = Math.min(preset.attack, tail / 3);
    const gain = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = preset.cutoff;
    const voice = ctx.createOscillator();
    voice.type = preset.wave;
    const hz = 440 * 2 ** ((pitch - 69) / 12);
    voice.frequency.value = hz;
    gain.gain.setValueAtTime(.0001, t);
    gain.gain.exponentialRampToValueAtTime(mode === 'follow' ? .033 : pitches.length > 1 ? .055 : .13, t + attack);
    gain.gain.exponentialRampToValueAtTime(.0001, t + tail);
    voice.connect(filter).connect(gain).connect(master);
    const overtone = instrument === 'electric' || instrument === 'bells' ? ctx.createOscillator() : null;
    const overtoneLevel = overtone ? ctx.createGain() : null;
    if (overtone && overtoneLevel) {
      overtone.frequency.value = hz * (instrument === 'bells' ? 2.76 : 2);
      overtoneLevel.gain.setValueAtTime(.3, t);
      overtoneLevel.gain.exponentialRampToValueAtTime(.001, t + tail * .55);
      overtone.connect(overtoneLevel).connect(filter);
      overtone.start(t);
      overtone.stop(t + tail);
    }
    let ended = false;
    voice.onended = () => {
      ended = true;
      voice.disconnect();
      overtone?.disconnect();
      overtoneLevel?.disconnect();
      filter.disconnect();
      gain.disconnect();
    };
    voice.start(t);
    voice.stop(t + tail);
    stops.push(() => {
      if (ended) return;
      const now = ctx.currentTime;
      const end = now < t ? now : Math.min(t + tail, now + .015);
      if (now >= t) {
        gain.gain.cancelAndHoldAtTime(now);
        gain.gain.setTargetAtTime(.0001, now, .003);
      }
      voice.stop(end);
      overtone?.stop(end);
    });
  });
  return () => stops.forEach((stop) => stop());
}

export function ChordInstrument({ chord, bpm = 120, deck, source, pitchShift = 0 }: {
  chord?: string; bpm?: number; deck: 'A' | 'B'; source?: ChordFollowSource; pitchShift?: number;
}) {
  const [instrument, setInstrument] = useState<Instrument>('piano');
  const [manual, setManual] = useState(false);
  const [root, setRoot] = useState('C');
  const [minor, setMinor] = useState(false);
  const [following, setFollowing] = useState(false);
  const [error, setError] = useState('');
  const chartChord = chord ?? '—';
  const chartRoot = chordNotes(chartChord)[0];
  const label = manual ? root + (minor ? 'm' : '') : chartRoot === undefined ? chartChord
    : noteNames[(chartRoot + pitchShift + 12) % 12] + (chartChord.endsWith('m') ? 'm' : '');
  const preset: Voice = voices[instrument];
  const notes = chordNotes(label).map((pitch) => pitch + preset.transposition);
  const panel = 'deck ' + deck;

  useEffect(() => {
    const engine = useAppStore.getState().engine;
    if (!engine || !source || !following || manual) return;
    return followChords(engine.ctx, source, (name, time, beat) => {
      const pitches = chordNotes(name).slice(0, 3).map((pitch) => pitch + preset.transposition + source.deck.semitones);
      return synthesize(engine.ctx, engine.master, pitches, instrument, time, beat, 'follow');
    });
  }, [following, instrument, manual, preset.transposition, source]);

  async function sound(pitches: number[], arpeggio = false) {
    if (!pitches.length) return;
    try {
      const { ctx, master } = await useAppStore.getState().ensureEngine();
      if (ctx.state === 'suspended') await ctx.resume();
      synthesize(ctx, master, pitches, instrument, ctx.currentTime, 60 / Math.max(40, bpm), arpeggio ? 'arpeggio' : 'manual');
      setError('');
    } catch {
      setError('Could not start instrument audio.');
    }
  }

  return (
    <details className="rounded border border-current/20 p-2">
      <summary className="cursor-pointer text-sm font-bold">
        Play the chord · {label}
      </summary>
      <div className="mt-2 grid gap-2" role="group" aria-label={'Chord instrument ' + panel}
        onKeyDown={(event) => {
          if (event.repeat || event.altKey || event.ctrlKey || event.metaKey ||
              event.target instanceof HTMLSelectElement || event.target instanceof HTMLInputElement) return;
          if (!/^[1-4]$/.test(event.key)) return;
          const pitch = notes[Number(event.key) - 1];
          if (pitch !== undefined) { event.preventDefault(); void sound([pitch]); }
        }}>
        <div className="flex flex-wrap items-center gap-2">
          <select className="studio-control" aria-label={'Instrument ' + panel} value={instrument}
            onChange={(event) => setInstrument(event.target.value as Instrument)}>
            {Object.entries(voices).map(([key, voice]) => <option key={key} value={key}>{voice.label}</option>)}
          </select>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={manual} onChange={(event) => {
              if (event.target.checked && chord && chordNotes(chord).length) {
                setRoot(chord.endsWith('m') ? chord.slice(0, -1) : chord);
                setMinor(chord.endsWith('m'));
              }
              setManual(event.target.checked);
            }} /> Choose chord manually
          </label>
          {manual && <>
            <select className="studio-control" aria-label={'Chord root ' + panel} value={root} onChange={(event) => setRoot(event.target.value)}>
              {noteNames.map((note) => <option key={note}>{note}</option>)}
            </select>
            <select className="studio-control" aria-label={'Chord quality ' + panel} value={minor ? 'minor' : 'major'}
              onChange={(event) => setMinor(event.target.value === 'minor')}>
              <option value="major">Major</option>
              <option value="minor">Minor</option>
            </select>
          </>}
        </div>
          <div className="flex flex-wrap items-center gap-2">
          <button type="button" className="studio-control" aria-pressed={following && !manual}
            disabled={!source || manual} onClick={() => setFollowing((value) => !value)}>
            {following && !manual ? 'Stop following track' : 'Follow track'}
          </button>
          <span className="text-xs text-slate-300">
            {source ? 'Plays the detected chord on each beat.' : 'Load a track with a beat grid and estimated chords.'}
          </span>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="studio-control" disabled={!notes.length} onClick={() => void sound(notes.slice(0, 3))}>
            {instrument === 'guitar' ? 'Strum chord' : 'Play chord'}
          </button>
          <button type="button" className="studio-control" disabled={!notes.length} onClick={() => void sound(notes, true)}>
            Arpeggio
          </button>
          {notes.map((note, index) => (
            <button key={note} type="button" className="studio-control" onClick={() => void sound([note])}>
              {index + 1} · {noteNames[note % 12]}{Math.floor(note / 12) - 1}
            </button>
          ))}
        </div>
      </div>
      {!notes.length && <p className="mt-2 text-xs text-slate-300">Load or seek to a part of the track with an estimated chord.</p>}
      {error && <p role="alert" className="mt-2 text-sm">{error}</p>}
    </details>
  );
}
