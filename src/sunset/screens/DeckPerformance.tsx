import { useEffect, useState } from 'react';
import { camelotToScale } from '../../lib/analysis/camelot';
import type { TrackAnalysis } from '../../lib/analysis/types';
import type { Deck } from '../../lib/engine/deck';

export function DeckPerformance({ deck, other, analysis, donor, bpm, automatic }: {
  deck?: Deck; other?: Deck; analysis?: TrackAnalysis; donor?: TrackAnalysis; bpm: number; automatic: boolean;
}) {
  const [filter, setFilter] = useState(0);
  const [echo, setEcho] = useState(0);
  const [division, setDivision] = useState(.5);
  const [reverb, setReverb] = useState(0);
  const [pitch, setPitch] = useState({ track: '', semitones: 0 });
  const track = analysis?.fileKey ?? '';
  const shift = pitch.track === track ? pitch.semitones : deck?.semitones ?? 0;
  const deckKey = analysis?.camelot;
  const otherKey = donor?.camelot;
  const match = deckKey && otherKey && deckKey.letter === otherKey.letter
    ? (camelotToScale(otherKey).rootPc + (other?.semitones ?? 0) - camelotToScale(deckKey).rootPc + 30) % 12 - 6
    : null;

  useEffect(() => { deck?.effects.setFilter(filter); }, [deck, filter]);
  useEffect(() => { deck?.effects.setEcho(echo, 60 / Math.max(30, bpm || 120) * division); }, [deck, echo, bpm, division]);
  useEffect(() => { deck?.effects.setReverb(reverb); }, [deck, reverb]);

  function changePitch(value: number) {
    deck?.setPitch(value);
    setPitch({ track, semitones: value });
  }

  return (
    <details className="rounded border border-current/20 p-2">
      <summary className="cursor-pointer text-sm font-bold">Deck FX & key</summary>
      <div className="mt-3 grid gap-3 text-xs">
        <label className="flex items-center gap-2">
          Filter <input aria-label={'Filter deck ' + deck?.id} className="min-w-0 flex-1" type="range" min="-1" max="1" step=".01"
            value={filter} disabled={!deck} onChange={(event) => setFilter(Number(event.target.value))} />
          <span>{filter < 0 ? 'Low-pass' : filter > 0 ? 'High-pass' : 'Neutral'}</span>
        </label>
        <label className="flex items-center gap-2">
          Echo <input aria-label={'Echo deck ' + deck?.id} className="min-w-0 flex-1" type="range" min="0" max="1" step=".01"
            value={echo} disabled={!deck} onChange={(event) => setEcho(Number(event.target.value))} />
        </label>
        <select aria-label={'Echo beat length deck ' + deck?.id} className="studio-control" value={division}
          onChange={(event) => setDivision(Number(event.target.value))} disabled={!deck}>
          <option value="0.25">¼ beat</option><option value="0.5">½ beat</option><option value="1">1 beat</option><option value="2">2 beats</option>
        </select>
        <label className="flex items-center gap-2">
          Reverb <input aria-label={'Reverb deck ' + deck?.id} className="min-w-0 flex-1" type="range" min="0" max="1" step=".01"
            value={reverb} disabled={!deck} onChange={(event) => setReverb(Number(event.target.value))} />
        </label>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="studio-control" onClick={() => { setFilter(0); setEcho(0); setReverb(0); }}>Reset FX</button>
          <label className="flex items-center gap-2">Key
            <input aria-label={'Semitones deck ' + deck?.id} type="number" className="studio-control w-18" min="-12" max="12"
              disabled={!track || automatic} value={shift} onChange={(event) => changePitch(Math.min(12, Math.max(-12, Number(event.target.value))))} />
          </label>
          <button type="button" className="studio-control" disabled={match === null || automatic} onClick={() => {
            if (match !== null) changePitch(match);
          }}>Match key</button>
        </div>
      </div>
    </details>
  );
}
