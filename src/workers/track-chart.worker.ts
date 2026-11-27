export interface ChordRegion {
  start: number;
  end: number;
  label: string;
}

export interface TrackChart {
  peaks: number[];
  chords: ChordRegion[];
  duration: number;
}

const notes = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];

self.onmessage = ({ data }: MessageEvent<{ samples: Float32Array; rate: number; bar: number }>) => {
  const { samples, rate, bar } = data;
  const duration = samples.length / rate;
  const peaks = Array.from({ length: 360 }, (_, bin) => {
    const start = Math.floor(bin * samples.length / 360);
    const end = Math.floor((bin + 1) * samples.length / 360);
    let peak = 0;
    for (let i = start; i < end; i += 2) peak = Math.max(peak, Math.abs(samples[i]));
    return peak;
  });
  const chords: ChordRegion[] = [];
  const step = Math.max(1, bar, duration / 240);
  for (let start = 0; start < duration; start += step) {
    const end = Math.min(duration, start + step);
    const chroma = new Float64Array(12);
    for (const fraction of [0.22, 0.56, 0.82]) {
      const middle = Math.floor((start + (end - start) * fraction) * rate);
      sampleChroma(samples, rate, middle, chroma);
    }
    const label = chordName(chroma);
    const previous = chords.at(-1);
    if (previous?.label === label) previous.end = end;
    else chords.push({ start, end, label });
  }
  postMessage({ peaks, chords, duration } satisfies TrackChart);
};

function sampleChroma(samples: Float32Array, rate: number, center: number, chroma: Float64Array) {
  const stride = 4;
  const length = 2048;
  const frame = new Float64Array(length);
  const start = center - length * stride / 2;
  let energy = 0;
  for (let i = 0; i < length; i++) {
    const sample = (samples[start + i * stride] ?? 0) * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / length));
    frame[i] = sample;
    energy += sample * sample;
  }
  if (energy < 0.025) return;
  const amplitudes = new Float64Array(60);
  for (let j = 0; j < amplitudes.length; j++) {
    const midi = 36 + j;
    const frequency = 440 * 2 ** ((midi - 69) / 12);
    const coefficient = 2 * Math.cos(2 * Math.PI * frequency * stride / rate);
    let prev = 0, prev2 = 0;
    for (let i = 0; i < length; i++) {
      const next = frame[i] + coefficient * prev - prev2;
      prev2 = prev;
      prev = next;
    }
    amplitudes[j] = Math.sqrt(Math.max(0, prev ** 2 + prev2 ** 2 - coefficient * prev * prev2));
  }
  for (let j = 0; j < amplitudes.length; j++) {
    if (amplitudes[j] >= (amplitudes[j - 1] ?? 0) && amplitudes[j] >= (amplitudes[j + 1] ?? 0)) {
      chroma[j % 12] += amplitudes[j];
    }
  }
}

function chordName(chroma: Float64Array): string {
  const total = chroma.reduce((a, b) => a + b, 0);
  if (!total) return '—';
  let best = 0;
  let label = '—';
  for (let root = 0; root < 12; root++) {
    for (const third of [3, 4]) {
      const tones = [chroma[root], chroma[(root + third) % 12], chroma[(root + 7) % 12]];
      const coverage = tones.reduce((a, b) => a + b, 0) / total;
      const score = coverage + 0.65 * Math.min(...tones) / total;
      if (coverage >= 0.43 && Math.min(...tones) / total >= 0.055 && score > best) {
        best = score;
        label = notes[root] + (third === 3 ? 'm' : '');
      }
    }
  }
  return label;
}
