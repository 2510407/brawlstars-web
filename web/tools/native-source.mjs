import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { ensureAssets } from './assets.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const args = process.argv.slice(2);
const apkIndex = args.indexOf('--apk');
if (args.some((arg, index) => arg !== '--all' && arg !== '--apk' && !(apkIndex >= 0 && index === apkIndex + 1))
  || apkIndex >= 0 && (!args[apkIndex + 1] || args[apkIndex + 1].startsWith('--'))) {
  throw new Error('Usage: npm run native:setup -- [--all] [--apk path/to/reference.apk]');
}
if (args.includes('--all') && apkIndex < 0) throw new Error('--all requires a local reference APK: --apk path/to/reference.apk --all');
if (apkIndex >= 0) {
  const command = process.platform === 'win32' ? 'python' : 'python3';
  const extraction = ['web/tools/extract-native-source.py', '--apk', resolve(args[apkIndex + 1]), ...(args.includes('--all') ? ['--all'] : [])];
  const result = spawnSync(command, extraction, { cwd: root, stdio: 'inherit', windowsHide: true });
  if (result.error || result.status !== 0) {
    console.error(result.error?.message ?? `${command} exited with ${result.status}`);
    process.exitCode = 1;
  }
} else {
  await ensureAssets('native');
}
