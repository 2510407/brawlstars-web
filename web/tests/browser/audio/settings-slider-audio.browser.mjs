import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';

const url = process.env.BRAWL_URL ?? 'http://127.0.0.1:5174';
const output = process.env.BRAWL_OUTPUT ?? 'test-results/settings-slider-audio';
const tickPath = '/assets/audio/settings/slider_tick_01.ogg';
const tickSha256 = 'bd0291c83549b2ec2cc8f8f7066d1da9df2cf33a02fdac0057425ea505f8e407';
const report = {
  status: 'running',
  playbackMeaning: 'play() promise fulfillment only; does not claim the sound was heard',
  cases: [],
  pageErrors: [],
};

await mkdir(output, { recursive: true });
const browser = await chromium.launch({ headless: true });
let activePage;
try {
  for (const viewport of [{ width: 1280, height: 720 }, { width: 844, height: 390 }]) {
    const context = await browser.newContext({ viewport, hasTouch: viewport.width === 844 });
    await context.addInitScript(({ audioPath }) => {
      localStorage.setItem('brawlstars.dev.profile.v1', JSON.stringify({
        version: 1, name: 'Slider Audio Audit', selected: 'shelly', mode: 'GemGrab', arena: '', difficulty: 'Normal',
        trophies: { shelly: 23 }, wins: 4, played: 6, sound: true, music: true,
        volume: 0.35, soundVolume: 0.35, musicVolume: 0.35, history: [],
      }));

      const telemetry = { attempts: [], playFulfilled: 0, playRejected: 0 };
      Object.defineProperty(window, '__sliderTickTelemetry', { value: telemetry });
      const nativePlay = HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play = function (...args) {
        let path = '';
        try { path = new URL(this.currentSrc || this.src, location.href).pathname; } catch {}
        if (path !== audioPath) return nativePlay.apply(this, args);

        const attempt = {
          src: path,
          volume: this.volume,
          playbackRate: this.playbackRate,
          settled: false,
          fulfilled: false,
        };
        telemetry.attempts.push(attempt);
        let result;
        try { result = nativePlay.apply(this, args); }
        catch (error) {
          attempt.settled = true;
          telemetry.playRejected++;
          throw error;
        }
        if (result && typeof result.then === 'function') {
          result.then(() => {
            attempt.settled = true;
            attempt.fulfilled = true;
            telemetry.playFulfilled++;
          }, () => {
            attempt.settled = true;
            telemetry.playRejected++;
          });
        } else {
          attempt.settled = true;
          attempt.fulfilled = true;
          telemetry.playFulfilled++;
        }
        return result;
      };
    }, { audioPath: tickPath });

    const page = await context.newPage();
    activePage = page;
    page.on('pageerror', error => report.pageErrors.push(String(error)));
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.native-home');

    const entry = await page.locator('script[type="module"][src^="/assets/index-"]').getAttribute('src');
    assert.ok(entry, 'compiled application entry should be present');
    const entryResponse = await page.request.get(new URL(entry, url).href);
    assert.equal(entryResponse.status(), 200, 'compiled application entry should be fetched over HTTP');
    const bundle = {
      path: entry,
      sha256: createHash('sha256').update(await entryResponse.body()).digest('hex'),
    };

    const manifestResponse = await page.request.get(new URL('/assets/audio/native/manifest.json', url).href);
    assert.equal(manifestResponse.status(), 200);
    const manifest = await manifestResponse.json();
    assert.equal(manifest.sounds?.SliderTick, undefined, 'SliderTick stays outside the global audio manifest');
    const tickResponse = await page.request.get(new URL(tickPath, url).href);
    assert.equal(tickResponse.status(), 200, 'published slider audio should be available over HTTP');
    const sourceSha256 = createHash('sha256').update(await tickResponse.body()).digest('hex');
    assert.equal(sourceSha256, tickSha256, 'published slider audio hash should match the source audit');

    const openSettings = async () => {
      await page.locator('.native-home [data-action="menu"]').click();
      await page.waitForSelector('.native-nav-menu[data-animation="idle"]');
      await page.locator('.native-nav-menu [data-action="settings"]').click();
      await page.waitForSelector('.native-settings');
    };
    await openSettings();
    const scope = page.locator('.native-settings');
    const sound = scope.locator('[data-setting="soundVolume"]');
    const music = scope.locator('[data-setting="musicVolume"]');
    assert.equal(await sound.inputValue(), '35');
    assert.equal(await music.inputValue(), '35');
    const afterOpen = await page.evaluate(() => window.__sliderTickTelemetry.attempts.length);
    assert.equal(afterOpen, 0, 'opening Settings should not play a slider tick');

    let requests = 0;
    await page.route(`**${tickPath}`, async route => {
      requests++;
      if (requests === 1) await route.fulfill({ status: 503, body: 'Temporarily unavailable' });
      else await route.continue();
    });

    const telemetry = () => page.evaluate(() => ({
      attempts: window.__sliderTickTelemetry.attempts.map(attempt => ({ ...attempt })),
      playFulfilled: window.__sliderTickTelemetry.playFulfilled,
      playRejected: window.__sliderTickTelemetry.playRejected,
    }));
    const waitSettled = async count => {
      await page.waitForFunction(expected => {
        const data = window.__sliderTickTelemetry;
        return data.attempts.length >= expected && data.attempts.slice(0, expected).every(attempt => attempt.settled);
      }, count);
    };
    const expectCount = async count => {
      const data = await telemetry();
      assert.equal(data.attempts.length, count, 'unexpected number of SliderTick play() intentions');
      return data;
    };

    await sound.focus();
    await sound.press('ArrowLeft');
    assert.equal(await sound.inputValue(), '34');
    assert.equal(await sound.evaluate(el => document.activeElement === el), true, 'keyboard focus should remain on the range');
    await waitSettled(1);
    let data = await expectCount(1);
    assert.equal(data.playRejected, 1, 'first SliderTick playback promise should reject for the injected 503');
    assert.equal(data.playFulfilled, 0);
    assert.equal(data.attempts[0].src, tickPath);
    assert.ok(Math.abs(data.attempts[0].volume - 0.07) < 0.000001, 'first tick should use the pre-change SFX level (0.35 × 0.2)');
    assert.equal(data.attempts[0].playbackRate, 1);

    await sound.press('ArrowLeft');
    assert.equal(await sound.inputValue(), '33');
    assert.equal(await sound.evaluate(el => document.activeElement === el), true);
    await waitSettled(2);
    data = await expectCount(2);
    assert.equal(requests, 2, 'the next changed value should issue a fresh source request');
    assert.equal(data.playFulfilled, 1, 'retry play() promise should fulfill');
    assert.equal(data.attempts[1].src, tickPath);
    assert.equal(data.attempts[1].playbackRate, 1);

    await sound.evaluate(el => el.dispatchEvent(new Event('input', { bubbles: true })));
    data = await expectCount(2);
    assert.equal(await sound.inputValue(), '33');
    assert.equal(await sound.evaluate(el => document.activeElement === el), true, 'same-valued input dispatch should retain range focus');

    await sound.press('End');
    assert.equal(await sound.inputValue(), '100');
    await waitSettled(3);
    await sound.press('End');
    assert.equal(await sound.inputValue(), '100');
    data = await expectCount(3);

    await scope.locator('[data-action="settings-audio:music:0"]').click();
    assert.equal(await music.inputValue(), '0');
    assert.equal(await sound.inputValue(), '100', 'music shortcut should leave SFX level unchanged');
    await waitSettled(4);
    data = await expectCount(4);
    assert.equal(data.attempts[3].volume, 0.2, 'music mute should not suppress the SFX tick');

    await music.focus();
    await music.press('ArrowRight');
    assert.equal(await music.inputValue(), '1');
    assert.equal(await music.evaluate(el => document.activeElement === el), true);
    await waitSettled(5);
    data = await expectCount(5);
    assert.equal(data.attempts[4].volume, 0.2);

    await scope.locator('[data-action="settings-audio:sound:0"]').click();
    assert.equal(await sound.inputValue(), '0');
    assert.equal(await music.inputValue(), '1', 'SFX shortcut should leave music level unchanged');
    await waitSettled(6);
    data = await expectCount(6);
    assert.equal(data.attempts[5].volume, 0.2, 'the sound:0 shortcut should play using the previous enabled SFX preference');

    await music.focus();
    await music.press('ArrowRight');
    assert.equal(await music.inputValue(), '2');
    data = await expectCount(6);
    assert.equal(await music.evaluate(el => document.activeElement === el), true);

    await scope.locator('[data-action="settings-audio:sound:100"]').click();
    assert.equal(await sound.inputValue(), '100');
    data = await expectCount(6);
    await sound.focus();
    await sound.press('ArrowLeft');
    assert.equal(await sound.inputValue(), '99');
    await waitSettled(7);
    data = await expectCount(7);
    assert.equal(data.attempts[6].volume, 0.2);
    assert.equal(await sound.evaluate(el => document.activeElement === el), true);

    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('brawlstars.dev.profile.v1')));
    assert.equal(saved.soundVolume, 0.99);
    assert.equal(saved.musicVolume, 0.02);
    assert.equal(saved.sound, true);
    assert.equal(saved.music, true);
    await page.keyboard.press('Escape');
    await page.waitForSelector('.native-settings', { state: 'detached' });
    await openSettings();
    assert.equal(await sound.inputValue(), '99');
    assert.equal(await music.inputValue(), '2');
    assert.equal(await page.evaluate(() => window.__sliderTickTelemetry.attempts.length), 7, 'reopening Settings should not create a tick');

    data = await telemetry();
    report.cases.push({
      ...viewport,
      bundle,
      sliderAudio: { path: tickPath, sha256: sourceSha256, attempts: data.attempts.length, playFulfilled: data.playFulfilled, playRejected: data.playRejected },
      checks: {
        globalManifestUnchanged: true,
        openingDoesNotTick: true,
        keyboardIntegerChanges: true,
        endpointNoOp: true,
        sameValueDispatchNoOp: true,
        playUsesPriorSfxVolume: true,
        failed503RequestRecovers: true,
        musicIndependentFromSfx: true,
        mutedSfxSuppressesTick: true,
        focusRetained: true,
        persistedSettings: true,
      },
      status: 'passed',
    });
    await context.close();
  }
  assert.deepEqual(report.pageErrors, []);
  report.status = 'passed';
} catch (error) {
  report.status = 'failed';
  report.failure = String(error.stack ?? error);
  process.exitCode = 1;
  await activePage?.screenshot({ path: `${output}/failure.png` }).catch(() => {});
} finally {
  await browser.close();
  await writeFile(`${output}/verification.json`, JSON.stringify(report, null, 2));
}
console.log(JSON.stringify(report, null, 2));
