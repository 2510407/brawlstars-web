import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';

const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

export async function assertCompiledEntry(page) {
  const observed = await page.evaluate(() => {
    const script = [...document.querySelectorAll('script[type="module"][src]')]
      .find(element => /\/(?:assets\/index-[\w-]+\.js|src\/main\.ts)$/.test(new URL(element.src).pathname));
    if (!script) return null;
    const url = new URL(script.src);
    const resourcePaths = performance.getEntriesByType('resource')
      .map(entry => { try { return new URL(entry.name).pathname; } catch { return ''; } });
    return { path: url.pathname, src: url.href, resourceObserved: resourcePaths.includes(url.pathname) };
  });

  assert.ok(observed, 'Expected the page to expose its Vite module entry');
  assert.ok(observed.resourceObserved, `Module entry was not found in page resource entries: ${observed.path}`);

  if (observed.path.endsWith('/src/main.ts')) {
    return { path: observed.path, sha256: null, matchesDist: null, mode: 'dev', resourceObserved: true };
  }

  const distHtmlUrl = new URL('../../dist/index.html', import.meta.url);
  const distHtml = await readFile(distHtmlUrl, 'utf8');
  const distPath = /src="([^"?]*\/assets\/index-[\w-]+\.js)(?:\?[^\"]*)?"/.exec(distHtml)?.[1];
  assert.ok(distPath, 'Expected a Vite compiled entry in web/dist/index.html');
  const normalizedDistPath = new URL(distPath, 'http://dist.invalid').pathname;
  assert.equal(observed.path, normalizedDistPath, 'Page module path differs from web/dist/index.html entry');

  const response = await page.request.get(observed.src);
  assert.equal(response.status(), 200, `Could not fetch page module entry: ${observed.src}`);
  const pageBytes = await response.body();
  const distBytes = await readFile(new URL(distPath.replace(/^\/+/, ''), distHtmlUrl));
  const pageHash = sha256(pageBytes);
  assert.equal(pageHash, sha256(distBytes), 'Page module bytes differ from web/dist entry bytes');
  return { path: observed.path, sha256: pageHash, matchesDist: true, mode: 'compiled', resourceObserved: true };
}
