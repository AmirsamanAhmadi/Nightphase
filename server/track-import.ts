import { execFile } from 'node:child_process';
import { access } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import type { Plugin } from 'vite';

const execute = promisify(execFile);
const audioHosts = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtu.be',
  'soundcloud.com', 'www.soundcloud.com', 'm.soundcloud.com', 'on.soundcloud.com']);
const videoId = /^[\w-]{11}$/;
const maxAudio = 48 * 1024 * 1024;

function trackUrl(value: string, spotify: boolean): URL | null {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
  if (spotify) return url.hostname === 'open.spotify.com' && /^\/track\/[a-zA-Z0-9]+\/?$/.test(url.pathname) ? url : null;
  if (!audioHosts.has(url.hostname)) return null;
  if (url.hostname.includes('soundcloud')) {
    const segments = url.pathname.split('/').filter(Boolean);
    return url.hostname === 'on.soundcloud.com' || (segments.length === 2 && segments[1] !== 'sets') ? url : null;
  }
  const id = url.hostname === 'youtu.be' ? url.pathname.split('/')[1] :
    url.pathname === '/watch' ? url.searchParams.get('v') :
      /^\/(shorts|live)\//.test(url.pathname) ? url.pathname.split('/')[2] : null;
  return id && videoId.test(id) ? new URL('https://www.youtube.com/watch?v=' + id) : null;
}

async function downloader() {
  if (process.platform === 'win32' && process.env.LOCALAPPDATA) {
    const installed = join(process.env.LOCALAPPDATA, 'Microsoft', 'WinGet', 'Packages',
      'yt-dlp.yt-dlp_Microsoft.Winget.Source_8wekyb3d8bbwe', 'yt-dlp.exe');
    try {
      await access(installed);
      return installed;
    } catch {
      // Fall back to a copy installed on PATH.
    }
  }
  return 'yt-dlp';
}

export function trackImport(): Plugin {
  let importing = false;
  const attach: NonNullable<Plugin['configureServer']> = (server) => {
    server.middlewares.use('/api/track-import', async (req, res) => {
      const reply = (status: number, body: object) => {
        res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify(body));
      };
      const origin = req.headers.origin;
      if (!['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress ?? '') ||
          req.method !== 'GET' || req.headers['sec-fetch-site'] === 'cross-site' ||
          (origin && origin !== 'http://' + req.headers.host)) {
        reply(403, { error: 'Open Nightphase locally to import tracks.' });
        return;
      }
      const params = new URL(req.url ?? '/', 'http://localhost').searchParams;
      const spotify = params.get('mode') === 'spotify';
      const url = trackUrl(params.get('url') ?? '', spotify);
      if (!url) {
        reply(400, { error: 'Enter a link to an individual YouTube video, SoundCloud track, or Spotify track.' });
        return;
      }
      if (spotify) {
        try {
          const endpoint = new URL('https://open.spotify.com/oembed');
          endpoint.searchParams.set('url', url.origin + url.pathname);
          const response = await fetch(endpoint, { signal: AbortSignal.timeout(10_000) });
          if (!response.ok) throw new Error();
          const data = await response.json() as { title?: string };
          if (!data.title) throw new Error();
          reply(200, { title: data.title });
        } catch {
          reply(502, { error: 'Spotify could not look up this track. Search for its title on YouTube or SoundCloud.' });
        }
        return;
      }
      if (importing) {
        reply(429, { error: 'Wait for the current import to finish.' });
        return;
      }
      importing = true;
      try {
        const { stdout } = await execute(await downloader(), [
          '--ignore-config', '--no-playlist', '--playlist-items', '1', '--no-progress',
          '--socket-timeout', '12', '--retries', '1', '--extractor-retries', '1',
          '--js-runtimes', 'node:' + process.execPath, '--max-filesize', '48M',
          '-f', 'bestaudio[ext=m4a]/bestaudio[ext=mp3]/bestaudio[ext=webm]/best[ext=mp4]',
          '-o', '-', '--', url.href,
        ], { encoding: 'buffer', maxBuffer: maxAudio, timeout: 100_000, windowsHide: true });
        if (!stdout.length) {
          reply(422, { error: 'No audio received. Try a smaller, publicly available track.' });
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': stdout.length, 'Cache-Control': 'no-store' });
        res.end(stdout);
      } catch (error) {
        const missing = (error as NodeJS.ErrnoException).code === 'ENOENT';
        reply(missing ? 503 : 422, { error: missing
          ? 'Install yt-dlp and restart Nightphase to import audio.'
          : 'Could not import audio from this link. Try a different public track or add a local audio file.' });
      } finally {
        importing = false;
      }
    });
  };
  return { name: 'mydj-track-import', configureServer: attach, configurePreviewServer: attach };
}
