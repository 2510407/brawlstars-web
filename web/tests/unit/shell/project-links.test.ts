import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { openProjectLink, PROJECT_WEBSITE } from '../../../src/ui/core/project-links';
import { AppUI } from '../../../src/ui/shell/app';

test('browser link opening has one gateway and no client route retains a Supercell URL', () => {
  const gateways: string[] = [];
  for (const name of readdirSync('src', { recursive: true }) as string[]) {
    if (!/\.(?:ts|js)$/.test(name)) continue;
    const source = readFileSync(join('src', name), 'utf8');
    assert.ok(!/https?:\/\/(?:[\w-]+\.)*supercell\.com\b/i.test(source), name);
    if (/\b(?:window|globalThis|self)\s*(?:\.\s*open|\[\s*['"]open['"]\s*\])\s*\(/.test(source)) gateways.push(name.replaceAll('\\', '/'));
  }
  assert.deepEqual(gateways, ['ui/core/project-links.ts']);
});

test('every former Supercell link uses the project website and isolates the opener', context => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const calls: unknown[][] = [];
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { open: (...args: unknown[]) => { calls.push(args); return null; } } });
  context.after(() => { if (previous) Object.defineProperty(globalThis, 'window', previous); else Reflect.deleteProperty(globalThis, 'window'); });
  assert.equal(PROJECT_WEBSITE, 'https://sonrevenge.lol/');
  for (const action of [
    'navigation-unavailable:support', 'navigation-unavailable:scid',
    'settings-unavailable:button_faq', 'settings-unavailable:button_sc_id',
    'settings-unavailable:button_terms', 'settings-unavailable:button_privacy',
    'settings-unavailable:button_parentsguide', 'shop-info:values',
  ]) {
    assert.equal(openProjectLink(action), true, action);
    assert.deepEqual(calls.at(-1), [PROJECT_WEBSITE, '_blank', 'noopener,noreferrer']);
  }
  assert.equal(calls.length, 8);
  for (const action of ['settings-unavailable:button_language', 'settings-unavailable:button_country',
    'settings-unavailable:button_receipts', 'navigation-unavailable:mapmaker', 'play', 'https://supercell.com/']) {
    assert.equal(openProjectLink(action), false, action);
  }
  assert.equal(calls.length, 8, 'unrelated controls must not open a website');
});

test('direct menu routing uses the same destination as the settings controls', context => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const calls: unknown[][] = [];
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { open: (...args: unknown[]) => { calls.push(args); } } });
  context.after(() => { if (previous) Object.defineProperty(globalThis, 'window', previous); else Reflect.deleteProperty(globalThis, 'window'); });
  const ui = Object.create(AppUI.prototype) as AppUI;
  ui.navigationUnavailable('support'); ui.navigationUnavailable('scid');
  assert.deepEqual(calls, Array.from({ length: 2 }, () => [PROJECT_WEBSITE, '_blank', 'noopener,noreferrer']));
});
