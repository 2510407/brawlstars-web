import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Mesh, OrthographicCamera, Texture } from 'three';
import { CombatClip, CombatGraphLibrary } from '../../../src/render/combat/combat-clip';
import { PENNY_ATLAS_WINDOWS } from '../../../src/render/combat/penny-atlas-window-build';

const bytes = (url: string) => readFileSync(new URL(`../public${url}`, new URL("../../", import.meta.url)));
const hash = (raw: Uint8Array) => createHash('sha256').update(raw).digest('hex');

test('published POT windows retain all original graph fields and vertex UVs while reducing atlas dimensions', () => {
  let before = 0, after = 0;
  assert.equal(Object.keys(PENNY_ATLAS_WINDOWS.graphs).length, 4);
  for (const [path, transport] of Object.entries(PENNY_ATLAS_WINDOWS.graphs)) {
    const originalRaw = bytes(path), raw = bytes(transport.path);
    assert.equal(hash(originalRaw), transport.originalSha256); assert.equal(hash(raw), transport.sha256);
    const original = JSON.parse(originalRaw.toString('utf8')), graph = JSON.parse(raw.toString('utf8'));
    assert.deepEqual({ ...graph, textures: original.textures }, original);
    assert.equal(graph.textures.length, 1);
    const texture = graph.textures[0], png = bytes(texture.path);
    assert.equal(hash(png), texture.sha256);
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], transport.dimensions);
    assert.deepEqual([texture.width, texture.height], transport.dimensions);
    assert.deepEqual(transport.window, [original.textures[0].width / texture.width, original.textures[0].height / texture.height, 0, 1 - original.textures[0].height / texture.height]);
    before += original.textures[0].width * original.textures[0].height * 4;
    after += texture.width * texture.height * 4;
  }
  assert.equal(before, PENNY_ATLAS_WINDOWS.rgba8Bytes.original);
  assert.equal(after, PENNY_ATLAS_WINDOWS.rgba8Bytes.windowed);
  assert.ok(after < before / 20);
});

test('sampling windows are opt-in, retain uploaded UVs, and copy their validated coefficients', () => {
  const [path, transport] = Object.entries(PENNY_ATLAS_WINDOWS.graphs)[0];
  const original = JSON.parse(bytes(path).toString('utf8')), graph = JSON.parse(bytes(transport.path).toString('utf8'));
  const textures = [new Texture()], window = [...transport.window] as [number, number, number, number];
  const provided = new Map([[0, window]]), normal = new CombatGraphLibrary(original, textures);
  const cropped = new CombatGraphLibrary(graph, textures, false, 'none', provided);
  window[0] = 99; provided.clear();
  assert.deepEqual(cropped.textureWindowFor(0), transport.window);
  assert.equal(normal.textureWindowFor(0), undefined);
  const clips: CombatClip[] = [];
  try {
    for (const [id, geometry] of normal.geometries) assert.deepEqual(cropped.geometries.get(id)!.getAttribute('uv').array, geometry.getAttribute('uv').array);
    const root = Object.keys(graph.exports)[0], camera = new OrthographicCamera();
    for (const library of [normal, cropped]) {
      const clip = new CombatClip(library, root); clips.push(clip); clip.update(0, 0, camera, 1, 0, 1);
      let meshes = 0;
      clip.root.traverse(node => { if (!(node instanceof Mesh)) return; meshes++;
        const material = Array.isArray(node.material) ? node.material[0] : node.material;
        if (!('uniforms' in material) || !('fragmentShader' in material)) throw new Error('Missing source shader');
        if (library === cropped) {
          assert.ok(String(material.fragmentShader).includes('texture2D(map,vUv*sourceWindow.xy+sourceWindow.zw)'));
          assert.deepEqual((material.uniforms as any).sourceWindow.value.toArray(), transport.window);
        } else assert.ok(String(material.fragmentShader).includes('texture2D(map,vUv)'));
      });
      assert.ok(meshes > 0);
    }
    assert.throws(() => new CombatGraphLibrary(graph, textures, false, 'none', new Map([[0, [3, 16, 0, -15] as const]])), /texture window/);
    assert.throws(() => new CombatGraphLibrary(graph, textures, false, 'none', new Map([[1, [8, 16, 0, -15] as const]])), /texture window/);
  } finally { clips.forEach(clip => clip.dispose()); normal.dispose(); cropped.dispose(); textures.forEach(texture => texture.dispose()); }
});
