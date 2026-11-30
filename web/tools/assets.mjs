import { createReadStream, createWriteStream } from 'node:fs';
import { link, mkdir, readFile, realpath, rename, rm, stat, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { dirname, isAbsolute, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import * as zlib from 'node:zlib';

const project = fileURLToPath(new URL('../../', import.meta.url));
const credentials = new Map();
const releases = new Map();
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const groups = { runtime: 'web/public/assets', fixtures: 'web/tests/fixtures/workspace/objects', native: 'binaries/source' };

function inside(base, path) {
  const name = relative(base, path);
  return name !== '' && !isAbsolute(name) && name !== '..' && !name.startsWith('../') && !name.startsWith('..\\');
}

export async function fileMatches(path, expected) {
  try {
    if ((await stat(path)).size !== expected.bytes) return false;
    const hash = createHash('sha256');
    for await (const block of createReadStream(path)) hash.update(block);
    return hash.digest('hex') === expected.sha256;
  } catch (error) { if (error.code === 'ENOENT') return false; throw error; }
}

async function githubHeaders(root) {
  if (credentials.has(root)) return credentials.get(root);
  const token = process.env.GH_TOKEN || process.env.GITHUB_TOKEN;
  if (token) {
    const headers = { 'User-Agent': 'brawlstars-web-assets', Authorization: `Bearer ${token}` };
    credentials.set(root, headers);
    return headers;
  }
  const result = spawnSync('git', ['credential', 'fill'], {
    cwd: root, input: 'protocol=https\nhost=github.com\n\n', encoding: 'utf8', windowsHide: true,
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'Never' },
  });
  const password = result.status === 0 ? /^password=(.+)$/m.exec(result.stdout)?.[1] : null;
  const headers = { 'User-Agent': 'brawlstars-web-assets', ...(password ? { Authorization: `Bearer ${password}` } : {}) };
  credentials.set(root, headers);
  return headers;
}

export async function downloadReleaseAsset(source, name, destination, expected, root = project) {
  if (!/^[a-zA-Z0-9][\w.-]*\/[a-zA-Z0-9][\w.-]*$/.test(source.repository) || !/^[a-zA-Z0-9][\w.-]*$/.test(source.release) || !/^[a-zA-Z0-9][\w.-]*$/.test(name)) {
    throw new Error('Invalid asset release identity');
  }
  let response = await fetch(`https://github.com/${source.repository}/releases/download/${source.release}/${name}`,
    { signal: AbortSignal.timeout(3_600_000) });
  if (response.status === 401 || response.status === 404) {
    await response.body?.cancel();
    const headers = await githubHeaders(root), key = `${source.repository}/${source.release}`;
    let release = releases.get(key);
    if (!release) {
      const metadata = await fetch(`https://api.github.com/repos/${source.repository}/releases/tags/${source.release}`,
        { headers, signal: AbortSignal.timeout(30_000) });
      if (!metadata.ok) throw new Error(`Asset release is unavailable (HTTP ${metadata.status}). Sign in to GitHub to access private release files.`);
      release = await metadata.json(); releases.set(key, release);
    }
    const asset = release.assets?.find(asset => asset.name === name);
    if (!asset) throw new Error(`The release is missing ${name}`);
    response = await fetch(asset.url, { headers: { ...headers, Accept: 'application/octet-stream' }, signal: AbortSignal.timeout(3_600_000) });
  }
  if (!response.ok || !response.body) throw new Error(`Could not download ${name} (HTTP ${response.status})`);
  await mkdir(dirname(destination), { recursive: true });
  const temporary = `${destination}.${process.pid}.partial`, hash = createHash('sha256');
  let bytes = 0, reportedAt = Date.now();
  try {
    await pipeline(Readable.fromWeb(response.body), new Transform({
      transform(block, _encoding, done) {
        bytes += block.length;
        if (bytes > expected.bytes) return done(new Error(`Download exceeds its declared size: ${name}`));
        if (Date.now() - reportedAt >= 10_000) {
          console.log(`Downloading ${name}: ${Math.floor(bytes / expected.bytes * 100)}%`); reportedAt = Date.now();
        }
        hash.update(block); done(null, block);
      },
    }), createWriteStream(temporary));
    if (bytes !== expected.bytes || hash.digest('hex') !== expected.sha256) throw new Error(`Downloaded asset failed its integrity check: ${name}`);
    await rename(temporary, destination);
  } finally { await rm(temporary, { force: true }); }
}

export function validateManifest(manifest) {
  if (!manifest || manifest.version !== 1 || !manifest.files || typeof manifest.files !== 'object' || Array.isArray(manifest.files) || !Array.isArray(manifest.parts)
    || !/^[a-zA-Z0-9][\w.-]*\/[a-zA-Z0-9][\w.-]*$/.test(manifest.repository) || !/^[a-zA-Z0-9][\w.-]*$/.test(manifest.release)) throw new Error('Invalid asset manifest');
  const objects = new Map();
  for (const [name, entry] of Object.entries(manifest.files)) {
    if (!name || isAbsolute(name) || /[\\:\0]/.test(name) || name.split('/').some(part => !part || part === '.' || part === '..')
      || !entry || !/^[a-f0-9]{64}$/.test(entry.sha256) || !Number.isSafeInteger(entry.bytes) || entry.bytes < 0 || entry.bytes > 256 * 1024 * 1024) {
      throw new Error(`Invalid asset path or identity: ${name}`);
    }
    let object = objects.get(entry.sha256);
    if (!object) { object = { bytes: entry.bytes, paths: [] }; objects.set(entry.sha256, object); }
    if (object.bytes !== entry.bytes) throw new Error('Asset hash has conflicting sizes');
    object.paths.push(name);
  }
  const partNames = new Set();
  for (const part of manifest.parts) {
    if (!part || !/^[a-zA-Z0-9][\w.-]*$/.test(part.name) || !/^[a-f0-9]{64}$/.test(part.sha256)
      || !Number.isSafeInteger(part.bytes) || part.bytes <= 0 || partNames.has(part.name)
      || part.compression !== undefined && part.compression !== 'gzip' && part.compression !== 'zstd') throw new Error('Invalid asset package');
    partNames.add(part.name);
  }
  return objects;
}

async function installedFilesPresent(base, manifest) {
  const entries = Object.entries(manifest.files);
  let index = 0, complete = true;
  await Promise.all(Array.from({ length: Math.min(16, entries.length) }, async () => {
    while (complete && index < entries.length) {
      const [name, expected] = entries[index++];
      try {
        const info = await stat(resolve(base, name));
        if (!info.isFile() || info.size !== expected.bytes) complete = false;
      } catch (error) { if (error.code === 'ENOENT') complete = false; else throw error; }
    }
  }));
  return complete;
}

export async function unpackAssets(path, base, objects, seen = new Set(), compression = 'gzip') {
  if (compression !== 'gzip' && compression !== 'zstd') throw new Error('Unsupported asset compression');
  if (compression === 'zstd' && typeof zlib.createZstdDecompress !== 'function') throw new Error('Zstandard resources require Node.js 24 or newer.');
  const input = createReadStream(path), stream = input.pipe(compression === 'zstd' ? zlib.createZstdDecompress() : zlib.createGunzip()), iterator = stream[Symbol.asyncIterator]();
  input.on('error', error => stream.destroy(error));
  let block = Buffer.alloc(0), offset = 0;
  const directories = new Set();
  async function bytes(size, allowEnd = false) {
    const result = Buffer.allocUnsafe(size); let written = 0;
    while (written < size) {
      if (offset === block.length) {
        const next = await iterator.next();
        if (next.done) { if (!written && allowEnd) return null; throw new Error('Asset package is truncated'); }
        block = next.value; offset = 0;
      }
      const length = Math.min(size - written, block.length - offset);
      block.copy(result, written, offset, offset + length); offset += length; written += length;
    }
    return result;
  }
  async function parent(path) {
    const directory = dirname(path);
    if (directories.has(directory)) return;
    await mkdir(directory, { recursive: true });
    const actual = await realpath(directory), actualBase = await realpath(base);
    if (actual !== actualBase && !inside(actualBase, actual)) throw new Error('Asset directory leaves the installation root');
    directories.add(directory);
  }
  try {
    for (;;) {
      const header = await bytes(40, true);
      if (!header) break;
      const hash = header.subarray(0, 32).toString('hex'), size = Number(header.readBigUInt64BE(32));
      const object = objects.get(hash);
      if (!object || seen.has(hash) || size !== object.bytes) throw new Error('Asset package contains an unexpected object');
      const content = await bytes(size);
      if (digest(content) !== hash) throw new Error('Asset package object failed its integrity check');
      const first = resolve(base, object.paths[0]);
      if (!inside(resolve(base), first)) throw new Error('Asset path leaves the installation root');
      await parent(first);
      const temporary = `${first}.${process.pid}.partial`;
      try { await writeFile(temporary, content); await rename(temporary, first); }
      finally { await rm(temporary, { force: true }); }
      for (const name of object.paths.slice(1)) {
        const destination = resolve(base, name);
        if (!inside(resolve(base), destination)) throw new Error('Asset path leaves the installation root');
        await parent(destination); await rm(destination, { force: true });
        try { await link(first, destination); }
        catch { await writeFile(destination, content); }
      }
      seen.add(hash);
    }
  } finally { input.destroy(); stream.destroy(); }
  return seen;
}

export async function ensureAssets(group = 'runtime', options = {}) {
  if (!Object.hasOwn(groups, group)) throw new Error('Unknown asset group');
  const root = options.root ?? project, manifestPath = resolve(root, `web/assets/${group}.json`);
  const content = await readFile(manifestPath), identity = digest(content), manifest = JSON.parse(content);
  const objects = validateManifest(manifest), base = resolve(root, groups[group]);
  const statePath = resolve(root, `web/.asset-cache/${group}.json`);
  const saveState = async state => {
    await mkdir(dirname(statePath), { recursive: true });
    const temporary = `${statePath}.${process.pid}.partial`;
    try { await writeFile(temporary, JSON.stringify(state)); await rename(temporary, statePath); }
    finally { await rm(temporary, { force: true }); }
  };
  let state;
  if (!options.verify) {
    try {
      state = JSON.parse(await readFile(statePath, 'utf8'));
      if (state?.sha256 === identity && state.completed === true && await installedFilesPresent(base, manifest)) return;
      if (state?.completed === true && state.sha256 !== identity && await installedFilesPresent(base, manifest)) {
        let unchanged = true;
        for (const [name, expected] of Object.entries(manifest.files)) {
          if (!await fileMatches(resolve(base, name), expected)) { unchanged = false; break; }
        }
        if (unchanged) {
          await saveState({ sha256: identity, completed: true });
          console.log(`Reused ${Object.keys(manifest.files).length} verified ${group} files.`);
          return;
        }
      }
      if (state?.sha256 === identity && state.completed === false && Array.isArray(state.objects)) {
        // Revalidate completed objects before trusting a resumable installation receipt.
        for (const hash of state.objects) {
          const object = objects.get(hash);
          if (!object) { state = undefined; break; }
          for (const name of object.paths) if (!await fileMatches(resolve(base, name), { sha256: hash, bytes: object.bytes })) {
            state = undefined; break;
          }
          if (!state) break;
        }
      } else state = undefined;
    } catch (error) { if (error.code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error; }
  }
  if (options.verify) {
    for (const [name, expected] of Object.entries(manifest.files)) if (!await fileMatches(resolve(base, name), expected)) throw new Error(`Asset is missing or changed: ${name}`);
    console.log(`Verified ${Object.keys(manifest.files).length} ${group} files.`);
  } else {
    const cache = options.cache ?? process.env.BRAWL_ASSET_CACHE ?? resolve(root, 'web/.asset-cache/downloads', manifest.release);
    const resume = state?.sha256 === identity && state.completed === false;
    const seen = new Set(resume && Array.isArray(state.objects) ? state.objects.filter(hash => objects.has(hash)) : []);
    const completed = new Set(resume && Array.isArray(state.parts) ? state.parts : []);
    for (const [index, part] of manifest.parts.entries()) {
      if (completed.has(part.sha256)) continue;
      const path = resolve(cache, part.name);
      console.log(`Preparing ${group} assets ${index + 1}/${manifest.parts.length} (${Math.ceil(part.bytes / 1_000_000)} MB)...`);
      if (!await fileMatches(path, part)) await downloadReleaseAsset(manifest, part.name, path, part, root);
      await unpackAssets(path, base, objects, seen, part.compression ?? 'gzip');
      completed.add(part.sha256);
      await saveState({ sha256: identity, completed: false, parts: [...completed], objects: [...seen] });
      if (!options.cache && !process.env.BRAWL_ASSET_CACHE) await rm(path, { force: true });
    }
    if (seen.size !== objects.size) throw new Error('The release does not contain every required asset');
    if (!options.cache && !process.env.BRAWL_ASSET_CACHE) for (const part of manifest.parts) await rm(resolve(cache, part.name), { force: true });
  }
  await saveState({ sha256: identity, completed: true });
}

export async function ensureRuntimeAssets(options = {}) {
  await ensureAssets('runtime', options);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const group = process.argv[3] ?? 'runtime', options = { verify: process.argv[2] === 'verify' };
    if (group === 'runtime') await ensureRuntimeAssets(options);
    else await ensureAssets(group, options);
  }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
