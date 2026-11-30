import { constants } from 'node:fs';
import { copyFile, link, mkdir, readFile, realpath, rename, rm } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { dirname, isAbsolute, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ensureAssets, ensureRuntimeAssets } from './assets.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
await ensureRuntimeAssets();
await ensureAssets('fixtures');
const manifest = JSON.parse(await readFile(new URL('../tests/fixtures/workspace/manifest.json', import.meta.url), 'utf8'));
const hash = bytes => createHash('sha256').update(bytes).digest('hex');

function inside(base, path) {
  const name = relative(base, path);
  return name !== '' && !isAbsolute(name) && name !== '..' && !name.startsWith(`..${process.platform === 'win32' ? '\\' : '/'}`);
}

async function matches(path, entry) {
  try {
    const bytes = await readFile(path);
    if (bytes.byteLength !== entry.bytes || hash(bytes) !== entry.sha256) throw new Error(`Test fixture differs from its manifest: ${path}`);
    return true;
  } catch (error) {
    if (error.code === 'ENOENT') return false;
    throw error;
  }
}

if (manifest.version !== 1 || !manifest.files || typeof manifest.files !== 'object') throw new Error('Invalid workspace fixture manifest');
let installed = 0;
for (const [name, entry] of Object.entries(manifest.files)) {
  const destination = resolve(root, name), source = resolve(root, entry.source);
  if (!name.startsWith('research/') || !inside(resolve(root, 'research'), destination)
    || !inside(resolve(root, 'web'), source) || !/^[a-f0-9]{64}$/.test(entry.sha256)
    || !Number.isSafeInteger(entry.bytes) || entry.bytes < 0) throw new Error(`Invalid fixture path or identity: ${name}`);
  if (await matches(destination, entry)) continue;
  if (!inside(root, await realpath(source)) || !await matches(source, entry)) throw new Error(`Test fixture source is missing: ${entry.source}`);
  await mkdir(dirname(destination), { recursive: true });
  if (!inside(root, await realpath(dirname(destination)))) throw new Error(`Fixture directory leaves the project: ${name}`);
  const temporary = `${destination}.${process.pid}.tmp`;
  try {
    try { await link(source, temporary); }
    catch { await copyFile(source, temporary, constants.COPYFILE_EXCL); }
    await rename(temporary, destination);
    installed++;
  } finally { await rm(temporary, { force: true }); }
}
if (installed) console.log(`Prepared ${installed} verified test fixtures.`);
