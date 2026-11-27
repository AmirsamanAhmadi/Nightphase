import type { TrackAnalysis } from '../analysis/types';
import type { LibraryFile } from '../library/scanner';
import { gridOf, phraseAtOrAfter, phraseAtOrBefore } from './grid';
import { rankCandidates, type EnergyDirection } from './selector';
import { effectiveBlendBars, MIN_GRID_CONFIDENCE } from './transition-scheduler';

const SAMPLE_RATE = 44100;
const MAX_SECONDS = 30 * 60;

export interface SetTrack {
  file: LibraryFile;
  analysis: TrackAnalysis;
}

export function orderSet(tracks: SetTrack[], energyDirection: EnergyDirection): SetTrack[] {
  const remaining = tracks.slice(1);
  const ordered = tracks.slice(0, 1);
  while (remaining.length) {
    const pick = rankCandidates(ordered[ordered.length - 1].analysis, remaining.map((t) => t.analysis), {
      energyDirection,
      recentFileKeys: [],
    })[0];
    const index = pick ? remaining.findIndex((t) => t.analysis.fileKey === pick.analysis.fileKey) : 0;
    ordered.push(...remaining.splice(index, 1));
  }
  return ordered;
}

interface Slot {
  start: number;
  cue: number;
  rate: number;
  end: number;
  fadeIn: number;
  fadeOut: number;
  bassIn: boolean;
  bassOut: boolean;
}

export function planSet(tracks: TrackAnalysis[], bars: number): Slot[] {
  const slots: Slot[] = [];
  for (const [index, track] of tracks.entries()) {
    const previous = slots[index - 1];
    const slot: Slot = {
      start: 0, cue: 0, rate: 1, end: track.durationSec,
      fadeIn: 0, fadeOut: 0, bassIn: false, bassOut: false,
    };
    if (previous) {
      const outgoing = tracks[index - 1];
      const from = gridOf(outgoing);
      const to = gridOf(track);
      const available = (previous.end - previous.start - previous.fadeIn) / 2;
      let fade = Math.min(10, available, track.durationSec / 3);
      let start = previous.end - fade;
      if (from && to && Math.min(outgoing.gridConfidence, track.gridConfidence) >= MIN_GRID_CONFIDENCE) {
        const ratio = from.bpm * previous.rate / to.bpm;
        const rate = [ratio, ratio / 2, ratio * 2].reduce((a, b) => Math.abs(a - 1) < Math.abs(b - 1) ? a : b);
        const bar = from.barSec / previous.rate;
        const blendBars = Math.min(effectiveBlendBars(bars, outgoing.gridConfidence, track.gridConfidence),
          Math.floor(Math.min(available, track.durationSec / (3 * rate)) / bar));
        const blend = blendBars * bar;
        const lastCue = outgoing.durationSec - blend * previous.rate;
        const exit = phraseAtOrBefore(from, lastCue);
        const entry = phraseAtOrAfter(to, 0);
        const exitTime = previous.start + (exit - previous.cue) / previous.rate;
        if (Math.abs(rate - 1) <= 0.08 && blendBars >= 2 &&
            exitTime >= previous.start + previous.fadeIn &&
            entry + 2 * blend * rate <= track.durationSec) {
          start = exitTime;
          fade = blend;
          slot.rate = rate;
          slot.cue = entry;
          slot.bassIn = previous.bassOut = true;
        }
      }
      previous.fadeOut = slot.fadeIn = fade;
      previous.end = start + fade;
      slot.start = start;
      slot.end = start + (track.durationSec - slot.cue) / slot.rate;
    }
    slots.push(slot);
  }
  return slots;
}

/** Overlap nearby grains at matching waveform phases so tempo changes preserve pitch. */
export function stretch(ctx: OfflineAudioContext, input: AudioBuffer, cue: number, rate: number, seconds: number): AudioBuffer {
  const length = Math.ceil(seconds * SAMPLE_RATE);
  const output = ctx.createBuffer(Math.min(2, input.numberOfChannels), length, SAMPLE_RATE);
  const source = Array.from({ length: output.numberOfChannels }, (_, i) => input.getChannelData(i));
  const target = source.map((_, i) => output.getChannelData(i));
  const offset = Math.round(cue * SAMPLE_RATE);
  const hop = 1024;
  let previous = offset;
  for (let frame = 0; frame < length; frame += hop) {
    const expected = offset + Math.round(frame * rate);
    let position = expected;
    if (frame && rate !== 1) {
      let best = -Infinity;
      for (let shift = -320; shift <= 320; shift += 8) {
        const candidate = expected + shift;
        if (candidate < offset || candidate + hop >= input.length) continue;
        let dot = 0;
        let power = 0;
        for (let i = 0; i < hop; i += 16) {
          const sample = source[0][candidate + i];
          dot += sample * (source[0][previous + hop + i] ?? 0);
          power += sample * sample;
        }
        const score = dot / Math.sqrt(power + 1e-9) * (1 - 0.3 * (shift / 320) ** 2);
        if (score > best) {
          best = score;
          position = candidate;
        }
      }
    }
    for (let ch = 0; ch < target.length; ch++) {
      for (let i = 0; i < 2 * hop && frame + i < length; i++) {
        const weight = frame === 0 && i < hop ? 1 : (1 - Math.cos(Math.PI * i / hop)) / 2;
        target[ch][frame + i] += (source[ch][position + i] ?? 0) * weight;
      }
    }
    previous = position;
  }
  return output;
}

export async function renderSet(tracks: SetTrack[], bars: number, progress: (message: string) => void): Promise<Blob> {
  if (tracks.length < 2) throw new Error('Select at least two analyzed tracks.');
  const slots = planSet(tracks.map((track) => track.analysis), bars);
  const duration = slots[slots.length - 1].end;
  if (duration > MAX_SECONDS) throw new Error('Choose a shorter set. Browser export supports up to 30 minutes.');
  const ctx = new OfflineAudioContext(2, Math.ceil(duration * SAMPLE_RATE), SAMPLE_RATE);
  const fadeIn = Float32Array.from({ length: 65 }, (_, i) => Math.sin(i * Math.PI / 128));
  const fadeOut = fadeIn.slice().reverse();
  for (const [index, track] of tracks.entries()) {
    progress(`Preparing ${index + 1} of ${tracks.length}`);
    const file = await track.file.handle.getFile();
    const audio = await ctx.decodeAudioData(await file.arrayBuffer());
    const slot = slots[index];
    const seconds = slot.end - slot.start;
    const source = ctx.createBufferSource();
    source.buffer = slot.rate === 1 ? audio : stretch(ctx, audio, slot.cue, slot.rate, seconds);
    const bass = ctx.createBiquadFilter();
    bass.type = 'lowshelf';
    bass.frequency.value = 160;
    const gain = ctx.createGain();
    source.connect(bass).connect(gain).connect(ctx.destination);
    if (slot.fadeIn) gain.gain.setValueCurveAtTime(fadeIn, slot.start, slot.fadeIn);
    if (slot.fadeOut) gain.gain.setValueCurveAtTime(fadeOut, slot.end - slot.fadeOut, slot.fadeOut);
    if (slot.bassIn) {
      bass.gain.setValueAtTime(-15, slot.start);
      bass.gain.setValueAtTime(-15, slot.start + slot.fadeIn * 0.45);
      bass.gain.linearRampToValueAtTime(0, slot.start + slot.fadeIn * 0.55);
    }
    if (slot.bassOut) {
      bass.gain.setValueAtTime(0, slot.end - slot.fadeOut * 0.55);
      bass.gain.linearRampToValueAtTime(-15, slot.end - slot.fadeOut * 0.45);
    }
    source.start(slot.start, slot.rate === 1 ? slot.cue : 0);
    source.stop(slot.end);
  }
  progress('Rendering WAV');
  return encodeWav(await ctx.startRendering());
}

export function encodeWav(audio: AudioBuffer): Blob {
  const dataSize = audio.length * 4;
  const header = new DataView(new ArrayBuffer(44));
  for (const [offset, text] of [[0, 'RIFF'], [8, 'WAVEfmt '], [36, 'data']] as const) {
    for (let i = 0; i < text.length; i++) header.setUint8(offset + i, text.charCodeAt(i));
  }
  header.setUint32(4, 36 + dataSize, true);
  header.setUint32(16, 16, true);
  header.setUint16(20, 1, true);
  header.setUint16(22, 2, true);
  header.setUint32(24, audio.sampleRate, true);
  header.setUint32(28, audio.sampleRate * 4, true);
  header.setUint16(32, 4, true);
  header.setUint16(34, 16, true);
  header.setUint32(40, dataSize, true);

  const left = audio.getChannelData(0);
  const right = audio.getChannelData(1);
  let peak = 1;
  for (let i = 0; i < audio.length; i++) peak = Math.max(peak, Math.abs(left[i]), Math.abs(right[i]));
  const pcm = new DataView(new ArrayBuffer(dataSize));
  for (let i = 0; i < audio.length; i++) {
    pcm.setInt16(i * 4, Math.round(left[i] * 32767 / peak), true);
    pcm.setInt16(i * 4 + 2, Math.round(right[i] * 32767 / peak), true);
  }
  return new Blob([header.buffer, pcm.buffer], { type: 'audio/wav' });
}
