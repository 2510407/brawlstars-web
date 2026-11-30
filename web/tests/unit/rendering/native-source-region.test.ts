import assert from 'node:assert/strict';
import test from 'node:test';
import { NativeUI, type NativeData } from '../../../src/ui/core/native';

function fixture(sourceRegion?: NonNullable<NativeData['textures'][0]['sourceRegion']>): NativeData {
  return {
    source: { sourceSha256: 'fixture', version: 1, unresolved: [] },
    exports: { fixture: 2 },
    clips: { 2: { children: [1], names: ['shape'], blending: [0], frames: [[[0, 0, 0]]], labels: {}, fps: 1, scalingGrid: null } },
    shapes: { 1: [{ texture: 0, vertices: [[0, 0, 0, 0], [10, 0, 65535, 0], [0, 10, 0, 65535]] }] },
    texts: {}, modifiers: {}, matrices: [[1, 0, 0, 1, 0, 0]], colors: [[255, 255, 255, 255, 0, 0, 0]],
    textures: { 0: { path: '/fixture.png', width: sourceRegion ? 20 : 100, height: sourceRegion ? 10 : 50,
      ...(sourceRegion ? { sourceRegion } : {}) } },
  };
}

const render = (data: NativeData) => new NativeUI(data).render(100, 50, [{ name: 'fixture', x: 0, y: 0 }], {}, 'fixture-', { width: 100, height: 50 });

test('SVG sourceRegion keeps atlas UV coordinates and positions crop at its source origin', () => {
  const markup = render(fixture({ width: 100, height: 50, x: 30, y: 12 }));
  assert.match(markup, /<pattern id="fixture-atlas-0" patternUnits="userSpaceOnUse" width="100" height="50"><image href="\/fixture\.png" x="30" y="12" width="20" height="10"\/><\/pattern>/);
  assert.match(markup, /points="0,0 100,0 0,50"/);
});

test('SVG atlas without sourceRegion keeps its original pattern markup and UV mapping', () => {
  const markup = render(fixture());
  assert.match(markup, /<pattern id="fixture-atlas-0" patternUnits="userSpaceOnUse" width="100" height="50"><image href="\/fixture\.png" width="100" height="50"\/><\/pattern>/);
  assert.match(markup, /points="0,0 100,0 0,50"/);
});

test('SVG sourceRegion validation rejects invalid dimensions and out-of-bounds regions', () => {
  for (const sourceRegion of [
    { width: 100, height: 50, x: 90, y: 0 },
    { width: 100, height: 50, x: -1, y: 0 },
    { width: 100, height: 50, x: 0.5, y: 0 },
    { width: 0, height: 50, x: 0, y: 0 },
  ]) assert.throws(() => render(fixture(sourceRegion)), /source region is invalid/);
});
