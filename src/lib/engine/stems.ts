import type { TrackAnalysis } from '../analysis/types';
import { camelotScore } from '../analysis/camelot';
import { encodeWav, stretch } from './set-export';

const RATE = 44100;

export interface Stems { instrumental: AudioBuffer; vocals: AudioBuffer }

export async function separateStems(buffer: AudioBuffer): Promise<Stems> {
  const ctx = new OfflineAudioContext(2, Math.ceil(buffer.duration * RATE), RATE);
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.connect(ctx.destination);
  source.start();
  const wave = encodeWav(await ctx.startRendering());
  const response = await fetch('/api/separate-vocals', { method: 'POST', body: wave });
  if (!response.ok || !response.headers.get('Content-Type')?.includes('application/octet-stream')) {
    const message = response.headers.get('Content-Type')?.includes('application/json')
      ? (await response.json()).error : 'Run Nightphase locally to use Demucs.';
    throw new Error(message);
  }
  const data = await response.arrayBuffer();
  const offset = 4 + new DataView(data).getUint32(0, true);
  const [instrumental, vocals] = await Promise.all([
    ctx.decodeAudioData(data.slice(4, offset)), ctx.decodeAudioData(data.slice(offset)),
  ]);
  return { instrumental, vocals };
}

export function vocalMatch(backing: TrackAnalysis, donor: TrackAnalysis) {
  if (!backing.camelot || !donor.camelot || camelotScore(backing.camelot, donor.camelot) < 2.5 ||
    Math.min(backing.keyConfidence, donor.keyConfidence) < 0.1 ||
    !backing.bpm || !donor.bpm) return null;
  const ratio = backing.bpm / donor.bpm;
  const rate = [ratio, ratio / 2, ratio * 2].reduce((best, value) =>
    Math.abs(value - 1) < Math.abs(best - 1) ? value : best);
  return Math.abs(rate - 1) <= 0.16 ? rate : null;
}

export async function replaceVocals(instrumental: AudioBuffer, vocals: AudioBuffer, rate: number,
  backingDownbeat: number, vocalDownbeat: number): Promise<AudioBuffer> {
  const ctx = new OfflineAudioContext(2, instrumental.length, RATE);
  const offset = backingDownbeat - vocalDownbeat / rate;
  const trim = Math.max(0, -offset * rate);
  const start = Math.max(0, offset);
  const duration = Math.min((vocals.duration - trim) / rate, instrumental.duration - start);
  if (duration <= 0) throw new Error('The vocal and backing sections do not overlap.');
  const backing = ctx.createBufferSource();
  backing.buffer = instrumental;
  const voice = ctx.createBufferSource();
  voice.buffer = stretch(ctx, vocals, trim, rate, duration);
  const headroom = ctx.createGain();
  headroom.gain.value = 0.72;
  backing.connect(headroom);
  voice.connect(headroom);
  headroom.connect(ctx.destination);
  backing.start();
  voice.start(start);
  return ctx.startRendering();
}
