import { useEffect, useRef, useState, type FormEvent } from 'react';

interface Video {
  id: { videoId: string };
  snippet: { title: string; channelTitle: string };
}

const VIDEO_ID = /^[a-zA-Z0-9_-]{11}$/;

function videoIdFromUrl(value: string): string | null {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  const host = url.hostname.replace(/^www\./, '');
  const path = url.pathname.split('/');
  const id = host === 'youtu.be' ? path[1] :
    ['youtube.com', 'music.youtube.com', 'm.youtube.com'].includes(host)
      ? url.searchParams.get('v') ?? path[2]
      : null;
  return id && VIDEO_ID.test(id) ? id : null;
}

export function YouTubeSearch({ onImport }: { onImport: (url: string) => void }) {
  const [query, setQuery] = useState('');
  const [key, setKey] = useState(() => sessionStorage.getItem('mydj-youtube-key') ?? '');
  const [results, setResults] = useState<Video[]>([]);
  const [preview, setPreview] = useState<{ id: string; title: string } | null>(null);
  const [status, setStatus] = useState('');
  const request = useRef<AbortController>(null);
  useEffect(() => () => request.current?.abort(), []);
  const videoId = videoIdFromUrl(query.trim());
  const searchUrl = 'https://www.youtube.com/results?' + new URLSearchParams({ search_query: query.trim() });

  async function search(event: FormEvent<HTMLFormElement>) {
    if (query.trim() && !key.trim() && !videoId) return;
    event.preventDefault();
    if (!query.trim()) return;
    request.current?.abort();
    setResults([]);
    setStatus('');
    if (videoId) {
      setPreview({ id: videoId, title: 'YouTube video' });
      return;
    }
    setPreview(null);
    const controller = new AbortController();
    request.current = controller;
    setStatus('Searching YouTube…');
    try {
      const params = new URLSearchParams({
        part: 'snippet', type: 'video', videoEmbeddable: 'true', maxResults: '12', q: query.trim(), key: key.trim(),
      });
      const response = await fetch('https://www.googleapis.com/youtube/v3/search?' + params, {
        signal: controller.signal,
      });
      if (!response.ok) {
        const { error } = await response.json() as { error?: { errors?: { reason?: string }[] } };
        const reason = error?.errors?.[0]?.reason;
        throw new Error(reason === 'quotaExceeded' ? 'YouTube API quota reached for today.' :
          'YouTube search failed. Check that your key allows YouTube Data API v3 and this app’s address.');
      }
      const { items } = await response.json() as { items: Video[] };
      if (controller.signal.aborted) return;
      const videos = items.filter(({ id }) => VIDEO_ID.test(id.videoId));
      setResults(videos);
      setStatus(videos.length ? '' : 'No videos found. Try a different artist or song title.');
    } catch (error) {
      if (!controller.signal.aborted) setStatus(error instanceof Error ? error.message : 'Search failed.');
    }
  }

  return (
    <section className="youtube-panel" aria-labelledby="youtube-heading">
      <h2 id="youtube-heading" className="youtube-heading mb-3 flex items-center gap-2">
        <span className="material-symbols-outlined text-cyan-300" aria-hidden="true">smart_display</span> YouTube
      </h2>
      <form onSubmit={(event) => void search(event)} action="https://www.youtube.com/results" method="get"
        target="_blank" rel="noopener" className="flex flex-col gap-3">
        <div className="grid grid-cols-[1fr_auto] gap-2">
          <input id="youtube-query" name="search_query" type="search" aria-label="Song, artist, or YouTube link"
            value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Song, artist, or YouTube link"
            required className="form-input youtube-input" />
          <button type="submit" disabled={!query.trim()} className="youtube-action">
            {videoId ? 'Preview' : key.trim() ? 'Search' : 'Search YouTube ↗'}
          </button>
        </div>
        <div className="flex flex-wrap justify-between gap-2 text-xs text-slate-300">
          <details>
            <summary>In-app search settings</summary>
            <label className="mt-2 flex flex-wrap items-center gap-2">
              YouTube Data API key
              <input type="password" value={key} onChange={(e) => {
                setKey(e.target.value);
                sessionStorage.setItem('mydj-youtube-key', e.target.value);
              }} autoComplete="off" className="form-input youtube-input" />
            </label>
          </details>
          {key.trim() && query.trim() && !videoId && (
            <a href={searchUrl} target="_blank" rel="noopener" className="text-cyan-300">Open YouTube search ↗</a>
          )}
        </div>
      </form>
      {status && <p role="status" className="mt-3 text-sm">{status}</p>}
      {preview && (
        <div className="mt-4 max-w-2xl">
          <iframe key={preview.id} src={'https://www.youtube-nocookie.com/embed/' + preview.id}
            title={preview.title} allow="encrypted-media; picture-in-picture" allowFullScreen
            className="aspect-video w-full rounded-xl border border-slate-600 bg-black" />
          <a href={'https://www.youtube.com/watch?v=' + preview.id} target="_blank" rel="noopener"
            className="mt-2 inline-block text-sm text-cyan-300">Watch on YouTube ↗</a>
          <button type="button" className="ml-4 text-sm text-cyan-300"
            onClick={() => onImport('https://www.youtube.com/watch?v=' + preview.id)}>Use link in mixer import ↑</button>
        </div>
      )}
      {results.length > 0 && (
        <ul className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {results.map(({ id, snippet }) => (
            <li key={id.videoId}>
              <button type="button" onClick={() => setPreview({ id: id.videoId, title: snippet.title })}
                className="youtube-result" aria-pressed={preview?.id === id.videoId}>
                <span className="font-bold">{snippet.title}</span>
                <span className="text-xs text-slate-300">{snippet.channelTitle}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
