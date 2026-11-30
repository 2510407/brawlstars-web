import type { Row } from '../../game/core/types';
import { BUFFIES_BUILD } from './buffies-data';
import { NativeUI, type NativeState } from '../core/native';
export const CLAW_PRESENTATION_BUILD = { version: '70.647.1', fingerprint: 'da3625411bc9a15c661ab761f5e716cc4c8f9ff2', path: '/assets/native/buffies/presentation.json', sha256: '10a614914e62d6dffbc544772f76385331d245c674d25ac0af0bca16bd5ecf53', cards: 99, slots: 165 } as const;
export const CLAW_TEXT_BUILD = { path: '/assets/native/buffies/presentation-text.json', sha256: 'c3bfbb8de2ef787d8f6a295bb0f5633e68cda39a103898b9ce64a77e21c18443', elf: 'ec549efe54b89a06c11a11e48f89bae109c954aa4871aad8611d5a850102ca74', fields: 214, power: 1 } as const;
export function unresolvedClawText(text: string) { return /<(?!\/?c[0-9a-f]*>)[^>]+>/i.test(text); }
interface Equipment { card: Row; buddy: Row; icon: string; title: string; description: string; difference: string }
export interface ClawPresentationData { build: { version: string; sha: string }; apkSha256: string; slots: Record<string, Equipment[]> }
export interface ClawTextData {
  build: { version: string; sha: string }; apkSha256: string; elfSha256: string; power: number; fields: number; presentationSha256: string;
  equipment: Record<string, Record<string, { template: string; text: string; route: 'legacy' | 'expression' }>>;
}
export class ClawPresentation {
  readonly unresolved = new Map<string, string>();
  constructor(readonly native: NativeUI, readonly data: ClawPresentationData, readonly copy: ClawTextData) {
    if (data.apkSha256 !== BUFFIES_BUILD.apk || data.build.version !== CLAW_PRESENTATION_BUILD.version || data.build.sha !== CLAW_PRESENTATION_BUILD.fingerprint
      || native.data.source.sourceSha256 !== BUFFIES_BUILD.common || native.data.source.unresolved.length || Object.keys(data.slots).length !== CLAW_PRESENTATION_BUILD.cards
      || Object.values(data.slots).reduce((n, slots) => n + slots.length, 0) !== CLAW_PRESENTATION_BUILD.slots) throw new Error('Claw equipment presentation belongs to an incomplete or different build');
    for (const slots of Object.values(data.slots)) for (const slot of slots) if (!native.data.exports[slot.icon] || slot.card.Buddies !== slot.buddy.Name || slot.title !== slot.card.TID) throw new Error('Claw equipment binding is incomplete');
    if (copy.apkSha256 !== BUFFIES_BUILD.apk || copy.elfSha256 !== CLAW_TEXT_BUILD.elf || copy.build.version !== CLAW_PRESENTATION_BUILD.version || copy.build.sha !== CLAW_PRESENTATION_BUILD.fingerprint
      || copy.presentationSha256 !== CLAW_PRESENTATION_BUILD.sha256 || copy.power !== CLAW_TEXT_BUILD.power || copy.fields !== CLAW_TEXT_BUILD.fields
      || Object.values(copy.equipment).reduce((n, fields) => n + Object.keys(fields).length, 0) !== CLAW_TEXT_BUILD.fields) throw new Error('Claw description context belongs to an incomplete or different build');
    const equipment = new Map(Object.values(data.slots).flat().map(slot => [slot.card.Name, slot]));
    for (const [name, fields] of Object.entries(copy.equipment)) {
      const slot = equipment.get(name); if (!slot) throw new Error('Claw description equipment is unresolved');
      for (const [key, field] of Object.entries(fields)) if (![slot.description, slot.difference].includes(key) || typeof field.template !== 'string' || typeof field.text !== 'string'
        || !unresolvedClawText(field.template) || unresolvedClawText(field.text) || !['legacy', 'expression'].includes(field.route)) throw new Error('Claw description source binding is incomplete');
    }
  }
  apply(card: Row, body: string, state: NativeState, paths: ReadonlyMap<string, number>, texts: Record<string, string>, power: number = CLAW_TEXT_BUILD.power) {
    if (power !== this.copy.power) throw new Error('Claw descriptions have no confirmed context for this Power level');
    const slots = this.data.slots[card.Name]; if (!slots) throw new Error('Claw equipment card is unresolved');
    state.fragments ??= new Map();
    const localized = (key: string) => { if (!key) return ''; const value = texts[key]; if (value === undefined) throw new Error(`Claw localization is missing: ${key}`); return value.replaceAll('\\n', '\n'); };
    const description = (name: string, key: string) => {
      const value = localized(key);
      if (unresolvedClawText(value)) {
        const field = this.copy.equipment[name]?.[key];
        if (!field || field.template.replaceAll('\\n', '\n') !== value) { this.unresolved.set(key, value); throw new Error(`Claw description context changed: ${name}/${key}`); }
        return field.text.replaceAll('\\n', '\n');
      }
      return value;
    };
    for (const [index, slot] of slots.entries()) {
      const n = index + 1, title = localized(slot.title);
      for (const child of [`item_${n}_ph`, `item_buffed_${n}_ph`, `item_${n}_locked/item_${n}_ph`]) {
        const path = `${body}/${child}/icon_ph`; if (paths.has(path)) state.fragments.set(path, this.native.fragment(slot.icon));
      }
      const text = (path: string, value: string) => { const full = body + '/' + path; if (paths.has(full)) state.text!.set(full, value); };
      text(`description_${n}/title_txt`, title); text(`description_${n}/description_txt`, description(slot.card.Name, slot.description));
      text(`buff_description_${n}/description_txt`, description(slot.card.Name, slot.difference));
      const missing = slot.card.MetaType === '5' ? 'GADGET' : slot.card.MetaType === '4' ? 'STARPOWER' : 'HC';
      text(`item_${n}_locked/description_txt`, localized('TID_BUDDY_MISSING_' + missing).replaceAll('<BASE>', title));
    }
  }
}
