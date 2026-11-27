import { makeTestLoop } from './testtones';
import { encodeWav } from './set-export';

const tracks = [
  { title: 'Neon Circuit', bpm: 122, toneHz: 55, notes: [0, 3, 7, 10] },
  { title: 'Night Drive', bpm: 124, toneHz: 55, notes: [0, 7, 12, 15] },
  { title: 'After Hours', bpm: 126, toneHz: 65.406, notes: [0, 4, 7, 11] },
];

export function stockTracks() {
  const ctx = new OfflineAudioContext(2, 1, 44100);
  return tracks.map(({ title, bpm, toneHz, notes }, index) => {
    const audio = makeTestLoop(ctx, { bpm, bars: 24, toneHz });
    const beat = 60 / bpm;
    const channels = [audio.getChannelData(0), audio.getChannelData(1)];
    for (let i = 0; i < audio.length; i++) {
      const t = i / audio.sampleRate;
      const pulse = t / (beat / 2);
      const step = Math.floor(pulse);
      const note = notes[(step + index * Math.floor(step / 8)) % notes.length];
      const env = Math.sin(Math.PI * Math.min(1, (pulse % 1) * 1.35)) ** 2;
      const lead = t > 8 * beat && t < audio.duration - 8 * beat
        ? 0.11 * env * Math.sin(2 * Math.PI * t * toneHz * 8 * 2 ** (note / 12)) : 0;
      for (let ch = 0; ch < 2; ch++) {
        const samples = channels[ch];
        samples[i] = samples[i] * 0.8 + lead * (ch === step % 2 ? 1 : 0.65);
      }
    }
    return { title, bpm, durationSec: audio.duration, major: index === 2, file: new File([encodeWav(audio)], title + '.wav', { type: 'audio/wav' }) };
  });
}
