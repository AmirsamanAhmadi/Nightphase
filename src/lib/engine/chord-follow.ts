import type { Deck } from './deck';
import type { ChordRegion } from '../../workers/track-chart.worker';

export interface ChordFollowSource {
  deck: Deck;
  fileKey: string;
  beatSeconds: number;
  firstBeat: number;
  chords: ChordRegion[];
}

export function followChords(ctx: AudioContext, source: ChordFollowSource,
  play: (chord: string, time: number, beatLength: number) => () => void): () => void {
  const { deck, fileKey, beatSeconds, firstBeat, chords } = source;
  const timeline = deck.timeline;
  let revision = timeline.revision;
  let cursor = ctx.currentTime;
  let scheduled: { time: number; ends: number; stop: () => void }[] = [];
  const beatIndex = (position: number) => Math.floor((position - firstBeat + 1e-7) / beatSeconds);

  function tick() {
    const now = ctx.currentTime;
    if (ctx.state !== 'running') return;
    scheduled = scheduled.filter(({ ends }) => ends > now);
    if (timeline.revision !== revision || deck.loaded?.fileKey !== fileKey) {
      for (const note of scheduled) if (note.time > now) note.stop();
      scheduled = scheduled.filter(({ time }) => time <= now);
      revision = timeline.revision;
      cursor = now;
    }
    if (deck.loaded?.fileKey !== fileKey) return;
    // Read the deck timeline in output time so tempo changes and loop wraps
    // move accompaniment beats along with the audio.
    const horizon = now + .085;
    let left = Math.max(now + .008, cursor);
    let before = timeline.trackTimeAt(left);
    while (left < horizon) {
      const right = Math.min(left + .008, horizon);
      const after = timeline.trackTimeAt(right);
      const rate = timeline.rateAt(right);
      if (before !== null && after !== null && rate > 0 && after < deck.durationSec) {
        const delta = after - before;
        const wraps = delta < 0 && deck.loop && Math.abs(after - deck.loop.start) < .03;
        const crossing = delta > 0 && delta <= (right - left) * rate + .001 &&
          beatIndex(after) > beatIndex(before);
        if (crossing || wraps) {
          const position = crossing ? firstBeat + beatIndex(after) * beatSeconds : deck.loop!.start;
          const time = Math.max(left, right - (after - position) / rate);
          const chord = chords.find((region) => position + .001 >= region.start && position + .001 < region.end);
          if (chord && chord.label !== '—') {
            const beat = beatSeconds / rate;
            scheduled.push({ time, ends: time + beat + .1, stop: play(chord.label, time, beat) });
          }
        }
      }
      left = right;
      before = after;
    }
    cursor = horizon;
  }
  const timer = window.setInterval(tick, 25);
  tick();
  return () => {
    window.clearInterval(timer);
    for (const note of scheduled) note.stop();
  };
}
