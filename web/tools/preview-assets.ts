import { createReadStream } from 'node:fs';
import { open, realpath, stat } from 'node:fs/promises';
import { createGzip } from 'node:zlib';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { extname, isAbsolute, relative, resolve } from 'node:path';

const MIME: Record<string, string> = {
  '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml',
  '.ogg': 'audio/ogg', '.wav': 'audio/wav', '.mp4': 'video/mp4', '.ttf': 'font/ttf', '.glb': 'model/gltf-binary',
  '.js': 'text/javascript', '.css': 'text/css',
};

function acceptsGzip(header = '') {
  const encodings = new Map(header.toLowerCase().split(',').map(entry => {
    const [name, ...options] = entry.trim().split(';');
    const quality = options.find(option => option.trim().startsWith('q='));
    const value = quality ? Number(quality.trim().slice(2)) : 1;
    return [name, Number.isFinite(value) && value >= 0 && value <= 1 ? value : 0] as const;
  }));
  return (encodings.get('gzip') ?? encodings.get('*') ?? 0) > 0;
}

export function previewAssets(root: string) {
  const directory = resolve(root);
  return (request: IncomingMessage, response: ServerResponse, next: (error?: unknown) => void) => {
    void (async () => {
      if (request.method !== 'GET' && request.method !== 'HEAD') return next();
      let pathname: string;
      try { pathname = decodeURIComponent(new URL(request.url ?? '/', 'http://localhost').pathname); }
      catch { response.writeHead(400).end(); return; }
      if (!pathname.startsWith('/assets/')) return next();
      const file = resolve(directory, pathname.slice('/assets/'.length));
      const name = relative(directory, file);
      if (isAbsolute(name) || name === '..' || name.startsWith('../') || name.startsWith('..\\')) {
        response.writeHead(403).end(); return;
      }
      let info;
      try {
        const actual = relative(await realpath(directory), await realpath(file));
        if (isAbsolute(actual) || actual === '..' || actual.startsWith('../') || actual.startsWith('..\\')) {
          response.writeHead(403).end(); return;
        }
        info = await stat(file);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return next();
        throw error;
      }
      if (!info.isFile()) return next();
      const extension = extname(file);
      let type = MIME[extension] ?? 'application/octet-stream';
      if (!extension && info.size) {
        const handle = await open(file, 'r');
        try {
          const header = Buffer.alloc(32); const { bytesRead } = await handle.read(header, 0, header.length, 0);
          const magic = header.subarray(0, bytesRead);
          if (magic.toString('ascii', 0, 4) === 'glTF') type = 'model/gltf-binary';
          else if (/^[\s]*[\[{]/.test(magic.toString('utf8'))) type = 'application/json';
        } finally { await handle.close(); }
      }
      const compressible = type === 'application/json' || type === 'model/gltf-binary' || type === 'image/svg+xml' || type === 'text/javascript' || type === 'text/css';
      const identityTag = `"${info.size.toString(16)}-${info.mtimeMs.toString(16)}"`;
      let range = request.headers.range;
      const ifRange = request.headers['if-range'];
      if (range && ifRange) {
        const validator = typeof ifRange === 'string' ? ifRange : '';
        const date = Date.parse(validator);
        const matches = validator === identityTag || (!validator.startsWith('"') && !validator.startsWith('W/')
          && Number.isFinite(date) && Math.floor(info.mtimeMs / 1000) <= Math.floor(date / 1000));
        if (!matches) range = undefined;
      }
      const compressed = !range && info.size >= 1024 && compressible && acceptsGzip(request.headers['accept-encoding']);
      const etag = compressed ? `${identityTag.slice(0, -1)}-gzip"` : identityTag;
      if (compressible) response.setHeader('Vary', 'Accept-Encoding');
      response.setHeader('ETag', etag);
      response.setHeader('Cache-Control', /(?:^|\/)[a-f0-9]{24,64}(?:\/|\.)/.test(pathname)
        ? 'public, max-age=31536000, immutable' : 'no-cache');
      response.setHeader('X-Content-Type-Options', 'nosniff');
      const validators = request.headers['if-none-match'];
      if (validators?.split(',').some(value => value.trim() === '*' || value.trim().replace(/^W\//, '') === etag)) {
        response.writeHead(304).end(); return;
      }
      let start = 0, end = info.size - 1;
      if (range) {
        const match = /^bytes=(\d*)-(\d*)$/.exec(range);
        if (match && (match[1] || match[2])) {
          start = match[1] ? Number(match[1]) : Math.max(0, info.size - Number(match[2]));
          end = match[1] && match[2] ? Math.min(Number(match[2]), info.size - 1) : info.size - 1;
        }
        if (!match || !match[1] && !match[2] || !Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start > end || start >= info.size) {
          response.writeHead(416, { 'Content-Range': `bytes */${info.size}` }).end(); return;
        }
        response.setHeader('Content-Range', `bytes ${start}-${end}/${info.size}`);
      }
      response.setHeader('Accept-Ranges', 'bytes');
      response.setHeader('Content-Type', type);
      if (compressed) response.setHeader('Content-Encoding', 'gzip');
      else response.setHeader('Content-Length', info.size ? end - start + 1 : 0);
      response.writeHead(range ? 206 : 200);
      if (request.method === 'HEAD' || !info.size) { response.end(); return; }
      const stream = createReadStream(file, { start, end });
      if (compressed) {
        const encoder = createGzip();
        stream.on('error', error => encoder.destroy(error));
        encoder.on('error', error => response.destroy(error));
        response.on('close', () => { stream.destroy(); encoder.destroy(); });
        stream.pipe(encoder).pipe(response);
      } else {
        stream.on('error', error => response.destroy(error));
        response.on('close', () => stream.destroy());
        stream.pipe(response);
      }
    })().catch(next);
  };
}
