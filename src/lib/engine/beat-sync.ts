import type { Deck } from './deck';
import type { Grid } from './grid';

export function syncBeats(target: Deck, reference: Deck, targetGrid: Grid, referenceGrid: Grid, now: number): number | null {
  const time = now + Math.max(target.scheduleAhead, reference.scheduleAhead) + .03;
  const referenceRate = reference.timeline.rateAt(time);
  const position = reference.timeline.trackTimeAt(time);
  const targetPosition = target.timeline.trackTimeAt(time) ?? 0;
  if (!referenceRate || position === null) return null;
  const rate = referenceRate * targetGrid.beatSec / referenceGrid.beatSec;
  if (rate < .75 || rate > 1.3) return null;
  const ratio = (position - referenceGrid.downbeatSec) / referenceGrid.beatSec;
  const phase = ratio - Math.floor(ratio);
  const offset = targetGrid.downbeatSec + phase * targetGrid.beatSec;
  let aligned = offset + Math.round((targetPosition - offset) / targetGrid.beatSec) * targetGrid.beatSec;
  if (aligned < 0) aligned += Math.ceil(-aligned / targetGrid.beatSec) * targetGrid.beatSec;
  if (aligned >= target.durationSec) aligned -= Math.ceil((aligned - target.durationSec + .001) / targetGrid.beatSec) * targetGrid.beatSec;
  if (aligned < 0 || aligned >= target.durationSec) return null;
  target.playAt({ ctxTime: time, trackTime: aligned, rate });
  return rate;
}
