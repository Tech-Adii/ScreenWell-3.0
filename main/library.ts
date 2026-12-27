import { app, shell } from 'electron';
import { mkdir, readdir, stat } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { Readable } from 'node:stream';
import path from 'node:path';

const mime: Record<string, string> = {
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.flac': 'audio/flac',
  '.m4a': 'audio/mp4',
  '.opus': 'audio/ogg',
};
const folder = (testing: boolean) =>
  path.join(app.getPath(testing ? 'userData' : 'music'), 'ScreenWell Songs');
export async function listSongs(open: boolean, testing: boolean) {
  const dir = folder(testing);
  await mkdir(dir, { recursive: true });
  if (open && !testing && (await shell.openPath(dir)))
    throw new Error('Could not open the music folder');
  return (await readdir(dir, { withFileTypes: true }))
    .filter((e) => e.isFile() && mime[path.extname(e.name).toLowerCase()])
    .map((e) => e.name)
    .sort((a, b) => a.localeCompare(b));
}
export async function musicFile(request: Request, testing: boolean) {
  try {
    const name = decodeURIComponent(new URL(request.url).pathname.slice('/songs/'.length));
    if (!(await listSongs(false, testing)).includes(name))
      return new Response(null, { status: 404 });
    const file = path.join(folder(testing), name);
    const { size } = await stat(file);
    const match = /^bytes=(\d+)-(\d*)$/.exec(request.headers.get('Range') ?? '');
    const start = Number(match?.[1] ?? 0),
      end = Math.min(size - 1, Number(match?.[2] || size - 1));
    if (start > end)
      return new Response(null, { status: 416, headers: { 'Content-Range': 'bytes */' + size } });
    const headers = new Headers({
      'Content-Type': mime[path.extname(name).toLowerCase()],
      'Content-Length': String(end - start + 1),
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'no-store',
    });
    if (match) headers.set('Content-Range', 'bytes ' + start + '-' + end + '/' + size);
    return new Response(
      Readable.toWeb(createReadStream(file, { start, end })) as ReadableStream<Uint8Array>,
      { status: match ? 206 : 200, headers },
    );
  } catch {
    return new Response(null, { status: 404 });
  }
}
