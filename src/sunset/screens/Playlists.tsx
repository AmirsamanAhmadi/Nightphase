import { useEffect, useState } from 'react';
import { listPlaylists, savePlaylist, type SavedPlaylist } from '../../lib/library/db';
import { useAppStore } from '../../state/store';

const lastPlaylist = 'mydj.last-playlist';

export function Playlists({ queue, onQueue }: { queue: string[]; onQueue: (keys: string[]) => void }) {
  const [saved, setSaved] = useState<SavedPlaylist[]>([]);
  const [selected, setSelected] = useState(() => localStorage.getItem(lastPlaylist) ?? '');
  const [active, setActive] = useState('');
  const [name, setName] = useState('');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void listPlaylists().then(setSaved, (error: unknown) => setStatus(String(error)));
  }, []);

  function remember(playlist: SavedPlaylist) {
    localStorage.setItem(lastPlaylist, playlist.id);
    setSelected(playlist.id);
    setActive(playlist.id);
    setName(playlist.name);
  }

  function load(id: string) {
    const playlist = saved.find((item) => item.id === id);
    if (!playlist) return;
    const store = useAppStore.getState();
    const existing = new Set(store.files.map(({ fileKey }) => fileKey));
    const restored = playlist.tracks.flatMap(({ file, analysis }) => {
      store.setAnalysisStatus(analysis.fileKey, 'done', analysis);
      store.mergeTags({ [analysis.fileKey]: analysis.tags });
      return existing.has(analysis.fileKey) ? [] : [{
        fileKey: analysis.fileKey, name: file.name, path: analysis.path, sizeBytes: file.size, imported: true,
        handle: { getFile: async () => file },
      }];
    });
    store.setFiles([...store.files, ...restored]);
    store.setLibraryStatus('ready');
    onQueue(playlist.tracks.map(({ analysis }) => analysis.fileKey));
    remember(playlist);
    setStatus('Loaded ' + playlist.name + '.');
  }

  async function save() {
    if (!name.trim() || !queue.length || busy) return;
    setBusy(true);
    setStatus('');
    try {
      const { files, analyses } = useAppStore.getState();
      const tracks = await Promise.all(queue.map(async (key) => {
        const entry = files.find((file) => file.fileKey === key);
        if (!entry || !analyses[key]) throw new Error('A selected track is unavailable.');
        return { file: await entry.handle.getFile(), analysis: analyses[key] };
      }));
      const playlist = { id: active || crypto.randomUUID(), name: name.trim(), updatedAt: Date.now(), tracks };
      await savePlaylist(playlist);
      setSaved((items) => [playlist, ...items.filter(({ id }) => id !== playlist.id)]);
      remember(playlist);
      setStatus('Saved ' + playlist.name + ' in this browser.');
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Could not save the playlist.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-label="Playlists" className="grid gap-2 rounded border border-current/20 p-3">
      <h3 className="font-bold">Playlists</h3>
      <div className="flex flex-wrap items-center gap-2">
        <select aria-label="Saved playlist" className="studio-control" value={selected}
          onChange={(event) => setSelected(event.target.value)} disabled={busy}>
          <option value="">Choose a saved playlist</option>
          {saved.map(({ id, name: label }) => <option key={id} value={id}>{label}</option>)}
        </select>
        <button type="button" className="studio-control" disabled={!selected || busy} onClick={() => load(selected)}>Load playlist</button>
        <button type="button" className="studio-control" disabled={busy || !saved.length}
          onClick={() => load(localStorage.getItem(lastPlaylist) ?? saved[0].id)}>Reload last playlist</button>
        <button type="button" className="studio-control" disabled={busy} onClick={() => {
          setActive('');
          setName('');
          onQueue([]);
          setStatus('New playlist. Choose tracks below and give your playlist a name.');
        }}>New playlist</button>
      </div>
      <form className="flex flex-wrap items-center gap-2" onSubmit={(event) => { event.preventDefault(); void save(); }}>
        <input aria-label="Playlist name" placeholder="Playlist name" maxLength={80} className="studio-control"
          value={name} disabled={busy} onChange={(event) => setName(event.target.value)} />
        <button className="studio-control" disabled={busy || !queue.length || !name.trim()}>{active ? 'Save changes' : 'Save playlist'}</button>
      </form>
      {status && <p role="status" className="text-sm">{status}</p>}
    </section>
  );
}
