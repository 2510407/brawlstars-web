import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';

const fixture = JSON.parse(readFileSync(new URL('../../../../research/native/trophy-world-next-audit/control-bindings.json', import.meta.url), 'utf8')) as {
  audit: string;
  basis: { findings: string; report: string };
  publishedGraphInventory: Array<{ scene: string; graph: string; evidence: string; source: string; sourceSha256: string; exports: number; clips: number; shapes: number }>;
  controls: Array<{
    export: string;
    exportClipId: number;
    exportPath: string;
    buttonPath: string;
    buttonClipId: number;
    buttonPose: { frame: number; childIndex: number; matrixId: number; transform: number[] };
    buttonLayers: Array<{ index: number; name: string; path: string; clipId: number; matrixId: number; transform: number[] }>;
    destinationStatus: string;
    activationRulesStatus: string;
    references: Array<{ kind: string; path: string; clipId: number; childIndex: number; textObjectId: string; matrixId: number; transform: number[]; tid: string; publishedText: string }>;
  }>;
};

function projectJson<T>(path: string): T {
  return JSON.parse(readFileSync(new URL(`../../${path}`, new URL("../../", import.meta.url)), 'utf8').replace(/^\uFEFF/, '')) as T;
}

test('published Trophy World graph inventory matches its export evidence', () => {
  assert.equal(fixture.audit, 'trophy-world-next-audit');
  const audit = projectJson<{ findings: Array<{ id: string; status: string }> }>(fixture.basis.findings);
  assert.ok(audit.findings.find(finding => finding.id === 'TW-001')?.status.includes('destinations'));
  assert.ok(readFileSync(new URL(`../../${fixture.basis.report}`, new URL("../../", import.meta.url)), 'utf8').includes('Limites des preuves'));

  const published = readdirSync(new URL('../../../public/assets/native', import.meta.url))
    .filter(name => name.startsWith('trophy_world_'))
    .filter(name => readFileSync(new URL(`../../web/public/assets/native/${name}/ui.json`, new URL("../../", import.meta.url)), 'utf8').length > 0)
    .sort();
  assert.deepEqual(fixture.publishedGraphInventory.map(item => item.scene).sort(), published);

  for (const item of fixture.publishedGraphInventory) {
    const graph = projectJson<{ source: { source: string; sourceSha256: string }; exports: Record<string, number>; clips: Record<string, unknown>; shapes: Record<string, unknown> }>(item.graph);
    const evidence = projectJson<{ source: string; sourceSha256: string; exports: number; clips: number; shapes: number }>(item.evidence);
    assert.equal(graph.source.source, item.source);
    assert.equal(graph.source.sourceSha256, item.sourceSha256);
    assert.deepEqual([Object.keys(graph.exports).length, Object.keys(graph.clips).length, Object.keys(graph.shapes).length], [item.exports, item.clips, item.shapes]);
    assert.deepEqual([evidence.source, evidence.sourceSha256, evidence.exports, evidence.clips, evidence.shapes], [item.source, item.sourceSha256, item.exports, item.clips, item.shapes]);
  }
});

test('quick-jump exports bind their graph button paths and authored poses', () => {
  const graph = projectJson<{
    exports: Record<string, number>;
    clips: Record<string, { children: number[]; names: string[]; frames: number[][][] }>;
    matrices: number[][];
  }>('web/public/assets/native/trophy_world_common/ui.json');

  assert.deepEqual(fixture.controls.map(control => control.export), ['trophy_quick_button_left', 'trophy_quick_button_right']);
  for (const control of fixture.controls) {
    assert.equal(graph.exports[control.export], control.exportClipId);
    assert.equal(control.exportPath, `/exports/${control.export}`);
    const exportClip = graph.clips[String(control.exportClipId)];
    const buttonIndex = exportClip.names.indexOf('button');
    assert.ok(buttonIndex >= 0, `${control.export} has a button child`);
    assert.equal(control.buttonPath, `${control.exportPath}/button`);
    assert.equal(exportClip.children[buttonIndex], control.buttonClipId);

    const [childIndex, matrixId] = exportClip.frames[0][buttonIndex];
    assert.deepEqual(control.buttonPose, {
      frame: 0,
      childIndex,
      matrixId,
      transform: graph.matrices[matrixId],
    });

    const buttonClip = graph.clips[String(control.buttonClipId)];
    assert.equal(control.buttonLayers.length, buttonClip.children.length);
    for (const layer of control.buttonLayers) {
      assert.equal(buttonClip.children[layer.index], layer.clipId);
      assert.equal(buttonClip.names[layer.index], layer.name);
      const pathName = layer.name || `child[${layer.index}]`;
      assert.equal(layer.path, `${control.buttonPath}/${pathName}`);
      const [, layerMatrixId] = buttonClip.frames[0][layer.index];
      assert.equal(layer.matrixId, layerMatrixId);
      assert.deepEqual(layer.transform, graph.matrices[layerMatrixId]);
    }

    assert.equal(control.destinationStatus, 'unresolved-by-audit');
    assert.equal(control.activationRulesStatus, 'unresolved-by-audit');
    assert.equal(Object.hasOwn(control, 'destination'), false);
  }
});

test('the right shortcut points to the real localized graph reference', () => {
  const graph = projectJson<{
    clips: Record<string, { children: number[]; names: string[]; frames: number[][][] }>;
    matrices: number[][];
    texts: Record<string, unknown>;
  }>('web/public/assets/native/trophy_world_common/ui.json');
  const publishedTexts = projectJson<Record<string, string>>('web/public/assets/native/texts.json');
  const control = fixture.controls.find(item => item.export === 'trophy_quick_button_right');
  assert.ok(control);
  assert.equal(control.references.length, 1);

  const reference = control.references[0];
  assert.equal(reference.kind, 'localized-text');
  assert.equal(reference.tid, 'TID_TROPHY_ROAD_NEXT_BIG_REWARD_SHORTCUT');
  const buttonClip = graph.clips[String(control.buttonClipId)];
  const targetIndex = buttonClip.names.indexOf('trophy_next_big_reward');
  assert.ok(targetIndex >= 0);
  const targetClipId = buttonClip.children[targetIndex];
  assert.equal(reference.path, `${control.buttonPath}/trophy_next_big_reward/${reference.tid}`);
  assert.equal(reference.clipId, targetClipId);

  const targetClip = graph.clips[String(targetClipId)];
  const tidIndex = targetClip.names.indexOf(reference.tid);
  assert.ok(tidIndex >= 0);
  const [childIndex, matrixId] = targetClip.frames[0][tidIndex];
  assert.equal(reference.childIndex, childIndex);
  assert.equal(reference.textObjectId, String(targetClip.children[tidIndex]));
  assert.ok(Object.hasOwn(graph.texts, reference.textObjectId));
  assert.equal(reference.matrixId, matrixId);
  assert.deepEqual(reference.transform, graph.matrices[matrixId]);
  assert.ok(Object.hasOwn(publishedTexts, reference.tid));
  assert.equal(reference.publishedText, publishedTexts[reference.tid]);
});
