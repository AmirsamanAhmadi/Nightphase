import { useAppStore } from '../state/store';
import { getAnalyzer } from '../lib/analysis/analyzer';
import { listImportedTracks, saveImportedTrack, type ImportedTrack } from '../lib/library/db';
import { readTags } from '../lib/library/metadata';

export function importKey(url: URL): string {
  const host = url.hostname.toLowerCase().replace(/^(www|m)\./, '');
  if (['youtu.be', 'youtube.com', 'music.youtube.com'].includes(host)) {
    const video = url.searchParams.get('v') ?? url.pathname.split('/').filter(Boolean).at(-1);
    if (video) return 'online|youtube|' + video;
  }
  return 'online|' + host + url.pathname.replace(/\/$/, '');
}

async function mountImports(saved: ImportedTrack[]) {
  const store = useAppStore.getState();
  const existing = new Set(store.files.map(({ fileKey }) => fileKey));
  const incoming = saved.filter(({ key }) => !existing.has(key));
  if (!incoming.length) return;

  const tags = Object.fromEntries(incoming.map((item) => [item.key, item.tags]));
  const tracks = incoming.map(({ key, file }) => ({
    fileKey: key, name: file.name, path: file.name, sizeBytes: file.size,
    imported: true, handle: { getFile: async () => file },
  }));
  store.setFiles([...store.files, ...tracks]);
  if (store.libraryStatus === 'empty') store.setLibraryStatus('ready');
  store.mergeTags(tags);
  const analyzer = getAnalyzer({ onStatus: store.setAnalysisStatus });
  await analyzer.enqueue(tracks, (key) => tags[key]);
}

export async function restoreImports() {
  await mountImports(await listImportedTracks());
}

export async function persistImport(file: File, url?: URL): Promise<boolean> {
  const key = url ? importKey(url) : ['imported-file', file.name, file.size, file.lastModified].join('|');
  if (useAppStore.getState().files.some(({ fileKey }) => fileKey === key)) return false;
  const track = { key, file, tags: await readTags(file) };
  try {
    await saveImportedTrack(track);
  } catch (error) {
    if (error instanceof DOMException && error.name === 'ConstraintError') {
      await restoreImports();
      return false;
    }
    if (error instanceof DOMException && error.name === 'QuotaExceededError') {
      throw new Error('Browser storage is full. This track was not saved.');
    }
    throw error;
  }
  await mountImports([track]);
  return true;
}
