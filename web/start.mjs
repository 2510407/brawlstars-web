import { existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { join, resolve } from 'node:path';
import { ensureRuntimeAssets } from './tools/assets.mjs';

const directory = fileURLToPath(new URL('.', import.meta.url));
const root = resolve(directory, '..');
const windows = process.platform === 'win32';

function run(command, args, cwd) {
  return new Promise((accept, reject) => {
    const child = spawn(command, args, { cwd, stdio: 'inherit', windowsHide: true });
    child.once('error', reject);
    child.once('exit', code => code === 0 ? accept() : reject(new Error(`${command} exited with ${code}`)));
  });
}

try {
  if (Number(process.versions.node.split('.')[0]) < 24) throw new Error('Install Node.js 24 or newer.');
  const vite = join(directory, 'node_modules/vite/bin/vite.js');
  if (!existsSync(vite)) {
    if (windows) await run('cmd.exe', ['/d', '/c', 'npm ci --no-audit --no-fund'], directory);
    else await run('npm', ['ci', '--no-audit', '--no-fund'], directory);
  }
  await ensureRuntimeAssets({ root });
  await run(process.execPath, [vite, '--host', '127.0.0.1', '--port', '5173', '--strictPort'], directory);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
