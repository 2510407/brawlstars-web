import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

export function formatBuildVersion(version: string, revision: string | undefined): string {
  const release = /^[0-9A-Za-z.+-]+$/.test(version) ? version : 'unknown';
  const sha = revision?.trim();
  return `v${release} · ${sha && /^[0-9a-f]{7,64}$/i.test(sha) ? sha.slice(0, 7).toLowerCase() : 'local'}`;
}

export function resolveBuildVersion(): string {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string };
  let revision = process.env.GITHUB_SHA;
  if (!revision) {
    try {
      revision = execFileSync('git', ['rev-parse', 'HEAD'], {
        cwd: new URL('../', import.meta.url), encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore']
      }).trim();
    } catch {
      // Source archives without Git metadata have no verifiable commit.
    }
  }
  return formatBuildVersion(pkg.version, revision);
}
