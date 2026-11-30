import { NativeUI, type NativeData } from '../core/native';
import { prepareRecruitRoadArtwork } from '../progression/recruit-road-data';
import { loadVerifiedJson } from '../../platform/data/verified-json';

export interface SelectorScenePin {
  path: string;
  sha256: string;
  sourceSha256: string;
  roots: readonly string[];
}
export interface SelectorAssetPins { standard: SelectorScenePin; popup: SelectorScenePin }
export interface SelectorAssets { standard: NativeUI; popup: NativeUI }

const requests = new Map<string, Promise<SelectorAssets>>();
export function loadSelectorAssets(pins: SelectorAssetPins): Promise<SelectorAssets> {
  const key = pins.standard.sha256 + ':' + pins.popup.sha256;
  let pending = requests.get(key);
  if (!pending) {
    const load = async (pin: SelectorScenePin) => {
      const data = await loadVerifiedJson<NativeData>(pin);
      if (data.source.sourceSha256 !== pin.sourceSha256 || data.source.unresolved.length
        || pin.roots.some(name => data.exports[name] === undefined)) throw new Error('Skin selector scene belongs to a different source');
      const native = new NativeUI(data);
      if (data.sprites) await prepareRecruitRoadArtwork(native, [...pin.roots]);
      else {
        const used = new Set(Object.values(data.shapes).flatMap(commands => commands.map(command => command.texture)));
        for (const id of used) {
          const texture = data.textures[id];
          if (!texture?.sha256) throw new Error('Skin selector atlas identity is missing');
          const response = await fetch(texture.path);
          if (!response.ok) throw new Error(`Skin selector atlas returned HTTP ${response.status}`);
          const bytes = await response.arrayBuffer();
          const digest = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(value => value.toString(16).padStart(2, '0')).join('');
          if (digest !== texture.sha256) throw new Error('Skin selector atlas changed');
          const bitmap = await createImageBitmap(new Blob([bytes]));
          const valid = bitmap.width === texture.width && bitmap.height === texture.height; bitmap.close();
          if (!valid) throw new Error('Skin selector atlas dimensions changed');
        }
      }
      return native;
    };
    pending = Promise.all([load(pins.standard), load(pins.popup)]).then(([standard, popup]) => ({ standard, popup }))
      .catch(error => { if (requests.get(key) === pending) requests.delete(key); throw error; });
    requests.set(key, pending);
  }
  return pending;
}
