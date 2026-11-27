import { useRef, useState } from 'react';
import { useAppStore } from '../state/store';
import { orderSet, renderSet } from '../lib/engine/set-export';
import type { EnergyDirection } from '../lib/engine/selector';

export function SetExport({ bars, energy, orderedKeys }: { bars: number; energy: EnergyDirection; orderedKeys?: string[] }) {
  const files = useAppStore((s) => s.files);
  const analyses = useAppStore((s) => s.analyses);
  const [excluded, setExcluded] = useState<string[]>([]);
  const [reorder, setReorder] = useState(!orderedKeys);
  const [progress, setProgress] = useState('');
  const [error, setError] = useState('');
  const busy = useRef(false);
  const analyzed = files.filter((file) => analyses[file.fileKey]);
  const ready = orderedKeys ? orderedKeys.flatMap((key) => analyzed.filter((file) => file.fileKey === key)) : analyzed;
  const tracks = ready.filter((file) => !excluded.includes(file.fileKey))
    .map((file) => ({ file, analysis: analyses[file.fileKey] }));

  async function download() {
    if (busy.current) return;
    busy.current = true;
    setError('');
    try {
      const wav = await renderSet(reorder ? orderSet(tracks, energy) : tracks, bars, setProgress);
      const url = URL.createObjectURL(wav);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'Nightphase-set.wav';
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
    } catch (error) {
      setError(error instanceof Error ? error.message : String(error));
    } finally {
      busy.current = false;
      setProgress('');
    }
  }

  return (
    <details className="rounded border border-current/20 p-2 text-xs">
      <summary className="cursor-pointer font-bold">Export DJ set</summary>
      <fieldset disabled={Boolean(progress)} className="mt-2 flex flex-col gap-2">
        {orderedKeys ? <p>Uses the track order from Set Builder.</p> : <>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={reorder} onChange={(e) => setReorder(e.target.checked)} />
          Order by key, tempo and energy
        </label>
        {ready.length === 0 && <p>Add music in the Library to choose tracks.</p>}
        <div className="max-h-36 overflow-y-auto">
          {ready.map((file) => (
            <label key={file.fileKey} className="flex items-center gap-2 py-1" title={file.path}>
              <input type="checkbox" checked={!excluded.includes(file.fileKey)} onChange={(e) => {
                setExcluded((keys) => e.target.checked
                  ? keys.filter((key) => key !== file.fileKey)
                  : [...keys, file.fileKey]);
              }} />
              <span className="truncate">{analyses[file.fileKey].tags.title}</span>
            </label>
          ))}
        </div>
        </>}
        <button type="button" disabled={tracks.length < 2} onClick={() => void download()}
          className="rounded border border-current/30 px-2 py-1 font-bold disabled:opacity-40">
          Download WAV · {tracks.length} tracks
        </button>
      </fieldset>
      <p role="status">{progress}</p>
      {error && <p role="alert">{error}</p>}
    </details>
  );
}
