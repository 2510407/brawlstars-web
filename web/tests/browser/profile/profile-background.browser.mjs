import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from '@playwright/test';

const ROOT = path.resolve(fileURLToPath(new URL("../../", import.meta.url)), '../..');
const OUT = path.resolve(process.env.BRAWL_OUTPUT ?? path.join(ROOT, 'web/test-results/profile-background-dev'));
const URL = process.env.BRAWL_URL ?? 'http://127.0.0.1:5174';
const SOURCE = path.resolve(process.env.BRAWL_SOURCE_ROOT ?? path.join(ROOT, 'web/src'));
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const files = ['ui/shell/native-assets.ts', 'ui/profile/native-profile.ts', 'ui/profile/profile-background.ts', 'ui/profile/profile-scroll-layer.ts', 'ui/profile/profile-actor-layer.ts'];
const sourceHashes = Object.fromEntries(await Promise.all(files.map(async name => [name, hash(await readFile(path.join(SOURCE, name)))])));
const runner = await readFile(import.meta.filename);
const report = { status: 'running', url: URL, sourceHashes, runnerSha256: hash(runner), checks: [], errors: [], failedResponses: [],
  limits: ['A static blue-backdrop strip is compared with Android; account content and complete Profile/native parity are outside this comparison.', 'Native runtime export/file selection remains unobserved.'] };
await mkdir(OUT, { recursive: true });
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1, reducedMotion: 'reduce' });
  page.setDefaultTimeout(60000);
  page.on('pageerror', e => report.errors.push(e.message));
  page.on('response', r => { if (r.status() >= 400) report.failedResponses.push(`${r.status()} ${r.url()}`); });
  await page.goto(URL);
  await page.locator('.native-home [data-action=profile]').first().click();
  await page.waitForSelector('.native-profile [data-profile-background=bg_anim_skulls]');
  report.sourceAnimationBindings = await page.locator('[data-profile-background=bg_anim_skulls] [data-native-motion]').count();
  assert.ok(report.sourceAnimationBindings > 0, 'Authored descendant skull timelines must remain bound to the shared clock');
  for (const field of ['current_elo', 'highest_elo'])
    assert.equal(await page.locator(`[data-native-path="profile_stats/stats_ranked/${field}/txt"]`).textContent(), '\u2014', 'Unknown ranked value must remain the original em dash');
  await page.evaluate(async () => {
    await document.fonts.ready;
    const paths = [...document.querySelectorAll('.native-profile .native-backdrop image')].map(e => e.getAttribute('href') ?? e.getAttribute('xlink:href'));
    await Promise.all(paths.map(src => new Promise((resolve, reject) => { const i = new Image(); i.onload = resolve; i.onerror = () => reject(Error(src)); i.src = src; })));
  });
  const candidate = path.join(OUT, 'profile-1600x900.png');
  await page.screenshot({ path: candidate });
  const native = path.join(ROOT, 'research/native/android-target-observation/root-shop-controller-20261129/before.png');
  const previous = path.join(ROOT, 'web/test-results/profile-mask-live-9443f4fa/profile-collapsed-1600x900.png');
  const comparison = JSON.parse(execFileSync('python', ['-c', `from PIL import Image
import sys,json
images=[Image.open(p).convert('RGB') for p in sys.argv[1:]]
assert all(i.size==(1600,900) for i in images)
def mae(a,b,rect):
 d=[abs(x-y) for row in range(rect[1],rect[3]) for col in range(rect[0],rect[2]) for x,y in zip(a.getpixel((col,row)),b.getpixel((col,row)))]
 return sum(d)/len(d)
r=(585,320,605,650)
print(json.dumps({'rectangle':r,'previousMeanAbsoluteRgbError':mae(images[0],images[1],r),'candidateMeanAbsoluteRgbError':mae(images[0],images[2],r)}))`, native, previous, candidate], { encoding: 'utf8' }));
  report.pixelComparison = { ...comparison, nativeSha256: hash(await readFile(native)), previousSha256: hash(await readFile(previous)), candidateSha256: hash(await readFile(candidate)) };
  assert.ok(comparison.candidateMeanAbsoluteRgbError < comparison.previousMeanAbsoluteRgbError * .2, 'Source popup backdrop must substantially reduce the observed blue error');
  report.checks.push('Source popup artwork reduces blue-backdrop strip error against the existing Android PNG.');
  assert.equal(await page.locator('.native-profile foreignObject[data-profile-actor] #game').count(), 1);
  await page.locator('[data-action=profile-expand]').click();
  assert.equal(await page.locator('.native-profile-emblem').count(), 111);
  await page.locator('.native-profile-scroll').evaluate(e => e.scrollTop = e.scrollHeight);
  assert.ok(await page.locator('.native-profile-scroll').evaluate(e => e.scrollTop > 0));
  await page.locator('[data-action=profile-expand]').click();
  assert.equal(await page.locator('.native-profile-emblem').count(), 10);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.waitForFunction(() => document.querySelector('.native-profile-art svg')?.getAttribute('width') === '1280' || document.querySelector('.native-profile-art svg')?.getBoundingClientRect().width === 1280);
  assert.equal(await page.locator('[data-profile-background=bg_anim_skulls]').count(), 1);
  assert.equal(await page.locator('.native-profile foreignObject[data-profile-actor] #game').count(), 1);
  await page.screenshot({ path: path.join(OUT, 'profile-1280x800.png') });
  await page.keyboard.press('Escape');
  await page.waitForSelector('.native-home');
  assert.equal(await page.locator('body > #game').count(), 1);
  await page.locator('.native-home [data-action=profile]').first().click();
  await page.waitForSelector('[data-profile-background=bg_anim_skulls]');
  report.checks.push('Expansion, scroll, collapse, resize, canvas ownership and reopen preserve the source backdrop and profile mask.');
  const entryUrl = await page.evaluate(() => [...document.scripts].map(x => x.src).find(x => /\/assets\/index-[^/]+\.js$/.test(x)) ?? null);
  report.bundle = entryUrl ? { path: new globalThis.URL(entryUrl).pathname, sha256: hash(Buffer.from(await (await page.request.get(entryUrl)).body())) } : null;
  if (process.env.BRAWL_BUNDLE_SHA) {
    assert.ok(report.bundle, 'Compiled entry missing');
    assert.equal(report.bundle.sha256, process.env.BRAWL_BUNDLE_SHA);
  }
  for (const name of files) assert.equal(hash(await readFile(path.join(SOURCE, name))), sourceHashes[name], `Source changed during run: ${name}`);
  assert.deepEqual(report.errors, []);
  assert.deepEqual(report.failedResponses, []);
  report.status = 'passed';
} catch (error) { report.status = 'failed'; report.error = String(error); throw error; }
finally {
  await writeFile(path.join(OUT, 'verification.json'), JSON.stringify(report, null, 2));
  await writeFile(path.join(OUT, 'runner.mjs'), runner);
  await browser.close();
  console.log(JSON.stringify(report));
}
