import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import type { Plugin } from 'vite';

const run = promisify(execFile);
const MAX_BYTES = 128 * 1024 * 1024;

export function stemSeparation(): Plugin {
  let busy = false;
  const attach: NonNullable<Plugin['configureServer']> = (server) => {
    server.middlewares.use('/api/separate-vocals', async (req, res) => {
      const error = (status: number, message: string) => {
        res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({ error: message }));
      };
      const origin = req.headers.origin;
      if (!['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress ?? '') ||
          req.method !== 'POST' || req.headers['sec-fetch-site'] === 'cross-site' ||
          (origin && origin !== 'http://' + req.headers.host)) {
        error(403, 'Open Nightphase locally to separate vocals.');
        return;
      }
      const length = Number(req.headers['content-length']);
      if (req.headers['content-type'] !== 'audio/wav' || !Number.isSafeInteger(length) || length < 44 || length > MAX_BYTES) {
        error(413, 'Choose a WAV under 128 MB for vocal separation.');
        return;
      }
      if (busy) {
        error(429, 'Wait for the current stem separation to finish.');
        return;
      }
      busy = true;
      let dir: string | undefined;
      try {
        const chunks: Buffer[] = [];
        let received = 0;
        for await (const chunk of req) {
          received += chunk.length;
          if (received > length) throw new Error('Invalid audio size.');
          chunks.push(chunk);
        }
        const wav = Buffer.concat(chunks);
        if (wav.length !== length || wav.toString('ascii', 0, 4) !== 'RIFF' || wav.toString('ascii', 8, 12) !== 'WAVE') {
          error(400, 'Invalid WAV audio.');
          return;
        }
        dir = await mkdtemp(join(tmpdir(), 'mydj-stems-'));
        const input = join(dir, 'track.wav');
        await writeFile(input, wav);
        await run('uv', ['run', '--isolated', '--python', '3.11', '--with', 'demucs==4.0.1',
          '--with', 'torch==2.5.1', '--with', 'torchaudio==2.5.1', '--with', 'soundfile',
          'python', '-m', 'demucs', '-d', 'cpu', '--two-stems', 'vocals', '-o', dir, input],
        { cwd: dir, timeout: 15 * 60_000, windowsHide: true });
        const stemDir = join(dir, 'htdemucs', 'track');
        const [instrumental, vocals] = await Promise.all([
          readFile(join(stemDir, 'no_vocals.wav')), readFile(join(stemDir, 'vocals.wav')),
        ]);
        const header = Buffer.alloc(4);
        header.writeUInt32LE(instrumental.length);
        res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Cache-Control': 'no-store',
          'Content-Length': header.length + instrumental.length + vocals.length });
        res.write(header);
        res.write(instrumental);
        res.end(vocals);
      } catch (cause) {
        const failure = cause as NodeJS.ErrnoException & { stderr?: string };
        error(422, failure.code === 'ENOENT' ? 'Install uv and restart Nightphase to use Demucs.' :
          'Demucs could not separate this audio. ' + (failure.stderr?.trim().split(/\r?\n/).at(-1)?.slice(0, 240) ?? 'Try a shorter track.'));
      } finally {
        busy = false;
        if (dir) await rm(dir, { recursive: true, force: true }).catch(() => undefined);
      }
    });
  };
  return { name: 'mydj-stem-separation', configureServer: attach, configurePreviewServer: attach };
}
