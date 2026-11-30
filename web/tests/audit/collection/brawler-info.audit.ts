import { readFileSync, writeFileSync } from 'node:fs';
import { BrawlerInfo, type BrawlerInfoData } from '../../../src/ui/collection/brawler-info';
import type { GameData } from '../../../src/game/core/types';

const DATA = JSON.parse(readFileSync(new URL('../../../public/assets/game-data.json', import.meta.url), 'utf8')) as GameData;
const SOURCE = JSON.parse(readFileSync(new URL('../../../public/assets/brawler-info.json', import.meta.url), 'utf8')) as BrawlerInfoData;
const TEXTS = JSON.parse(readFileSync(new URL('../../../public/assets/native/texts.json', import.meta.url), 'utf8')) as Record<string, string>;
const info = new BrawlerInfo(DATA, SOURCE, TEXTS);
const items = DATA.roster.map(brawler => ({ id: brawler.id, ...info.summary(brawler), speed: info.speed(brawler), attackDescription: info.description(brawler, false), superDescription: info.description(brawler, true), attackStats: info.details(brawler, false), superStats: info.details(brawler, true) }));
const report = { build: DATA.build, items, unresolved: [...info.unresolved.values()], nativeAndroidComparison: 'unrun' };
writeFileSync(new URL('../../../../research/native/brawler-info-value-audit.json', import.meta.url), JSON.stringify(report, null, 2));
console.log(JSON.stringify({ heroes: items.length, unresolved: report.unresolved }));
