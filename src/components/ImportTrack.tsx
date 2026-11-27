import { useRef, useState } from 'react';

const isSpotify = (url: URL) => url.hostname === 'open.spotify.com';

async function fetchTrack(url: URL) {
  const params = new URLSearchParams({ url: url.href, mode: isSpotify(url) ? 'spotify' : 'audio' });
  const response = await fetch('/api/track-import?' + params);
  if (!response.ok || !response.headers.get('Content-Type')?.includes(isSpotify(url) ? 'application/json' : 'application/octet-stream')) {
    const message = response.headers.get('Content-Type')?.includes('application/json')
      ? (await response.json()).error : 'Open Nightphase with npm run dev or npm run preview to import online tracks.';
    throw new Error(message);
  }
  return response;
}

async function audioFile(response: Response, url: URL, title: string) {
  const blob = await response.blob();
  const bytes = new Uint8Array(await blob.slice(0, 16).arrayBuffer());
  const mp4 = String.fromCharCode(...bytes.slice(4, 8)) === 'ftyp';
  const webm = bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3;
  const ext = mp4 ? 'm4a' : webm ? 'webm' : 'mp3';
  const label = title.trim() || url.searchParams.get('v') ||
    url.pathname.split('/').filter(Boolean).at(-1)?.replaceAll('-', ' ') || url.hostname;
  return new File([blob], label + '.' + ext, { type: mp4 ? 'audio/mp4' : webm ? 'audio/webm' : 'audio/mpeg' });
}

export function ImportTrack({ source, onSource, add, hasTrack }: {
  source: string;
  onSource: (url: string) => void;
  add: (file: File, url: URL) => Promise<boolean>;
  hasTrack: (url: URL) => boolean;
}) {
  const [title, setTitle] = useState('');
  const [reference, setReference] = useState('');
  const [status, setStatus] = useState('');
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const links = source.trim().split(/\s+/).filter(Boolean);
  const singleSpotify = links.length === 1 && /^https:\/\/open\.spotify\.com\//i.test(links[0]);

  async function submit() {
    if (!links.length || lock.current) return;
    lock.current = true;
    setBusy(true);
    setReference('');
    setErrors([]);
    setStatus(singleSpotify ? 'Looking up track…' : 'Importing audio…');
    try {
      if (singleSpotify) {
        const response = await fetchTrack(new URL(links[0]));
        const { title: track } = await response.json();
        setReference(track);
        setTitle(track);
        setStatus('Choose an audio source for this track, then paste its link here.');
        return;
      }
      let added = 0;
      let existing = 0;
      const failures: { link: string; message: string }[] = [];
      for (const [index, link] of links.entries()) {
        setStatus('Importing track ' + (index + 1) + ' of ' + links.length + '…');
        try {
          const url = new URL(link);
          if (isSpotify(url)) throw new Error('Look up each Spotify reference separately to find its audio source.');
          if (hasTrack(url)) {
            existing++;
            continue;
          }
          const file = await audioFile(await fetchTrack(url), url, links.length === 1 ? title : '');
          if (await add(file, url)) added++;
          else existing++;
        } catch (error) {
          failures.push({ link, message: error instanceof Error ? error.message : 'Import failed.' });
        }
      }
      onSource(failures.map(({ link }) => link).join('\n'));
      if (!failures.length) setTitle('');
      setErrors(failures.map(({ link, message }) => link + ' — ' + message));
      setStatus([
        added ? added + ' saved to the library.' : '',
        existing ? existing + ' already in the library.' : '',
        failures.length ? failures.length + ' could not be imported.' : '',
      ].filter(Boolean).join(' '));
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Import failed.');
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  return (
    <section className="youtube-panel" aria-labelledby="import-heading">
      <h2 id="import-heading" className="youtube-heading mb-3">Import to mixer</h2>
      <form className="grid gap-3" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        <textarea required aria-label="Track links" placeholder="Paste individual YouTube or SoundCloud links, one per line"
          value={source} rows={3} disabled={busy} onChange={(e) => onSource(e.target.value)}
          className="form-textarea youtube-input" />
        <div className="flex flex-wrap gap-2">
          <input aria-label="Track name" placeholder="Track name (optional)" value={title} disabled={busy || links.length > 1}
            onChange={(e) => setTitle(e.target.value)} className="form-input youtube-input max-w-md" />
          <button className="youtube-action" disabled={busy || !links.length}>
            {singleSpotify ? 'Find audio sources' : links.length > 1 ? 'Import tracks' : 'Import audio'}
          </button>
        </div>
      </form>
      {status && <p role="status" className="mt-3 text-sm">{status}</p>}
      {errors.length > 0 && <ul className="mt-2 break-all text-sm text-rose-300">{errors.map((error, index) => <li key={index}>{error}</li>)}</ul>}
      {reference && (
        <div className="mt-2 flex flex-wrap gap-4 text-sm text-cyan-300">
          <a href={'https://www.youtube.com/results?' + new URLSearchParams({ search_query: reference })}
            target="_blank" rel="noopener">Find on YouTube ↗</a>
          <a href={'https://soundcloud.com/search/sounds?' + new URLSearchParams({ q: reference })}
            target="_blank" rel="noopener">Find on SoundCloud ↗</a>
        </div>
      )}
    </section>
  );
}
