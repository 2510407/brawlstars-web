import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { Match } from '../../../src/game/core/match';
import { RULES } from '../../../src/game/core/config';
import type { Arena, GameData } from '../../../src/game/core/types';

const CONFIG = { seconds: 10, step: RULES.tick, output: new URL('../../../../research/native/combat-roster-audit.json', import.meta.url) };
const data = JSON.parse(await readFile(new URL('../../../public/assets/game-data.json', import.meta.url), 'utf8')) as GameData;
const arena: Arena = { Name: 'combat-roster-audit', TID: '', Map: '', displayName: 'Combat source audit', GameModeVariation: 'GemGrab', LocationTheme: 'Default', rows: Array.from({ length: 31 }, () => '.'.repeat(31)) };
const report = { build: data.build, status: 'running', nativeAndroidComparison: 'unrun', scenario: '222 induced local attack/Super fixtures, frozen bots, open arena, ten seconds each', cases: [] as object[], failures: [] as string[] };
try {
  for (const brawler of data.roster) for (const ultimate of [false, true]) {
    const match = new Match(data, arena, brawler.id, 'Normal', 72);
    for (const fighter of match.fighters) Object.assign(fighter, { x: 2, y: 2, shield: 0, cooldown: 9999, nextThink: Infinity, path: [], hp: 1e8, maxHp: 1e8 });
    Object.assign(match.player, { x: 10, y: 20, cooldown: 0, superCharge: 1 });
    Object.assign(match.fighters[3], { x: 10, y: 17 });
    const accepted = match.attack(match.player, match.fighters[3], ultimate), projectiles = new Set<string>(), areas = new Set<string>(), statuses = new Set<string>();
    let peakProjectiles = 0, peakAreas = 0;
    for (let tick = 0; tick < Math.round(CONFIG.seconds / CONFIG.step); tick++) {
      match.step(CONFIG.step);
      peakProjectiles = Math.max(peakProjectiles, match.bullets.length); peakAreas = Math.max(peakAreas, match.areas.length);
      for (const bullet of match.bullets) { projectiles.add(bullet.source.Name); assert.ok([bullet.x, bullet.y, bullet.vx, bullet.vy, bullet.damage, bullet.remaining, bullet.age].every(Number.isFinite), `Invalid projectile ${brawler.id}`); }
      for (const area of match.areas) { areas.add(area.source.Name); assert.ok([area.x, area.y, area.radius, area.duration, area.damage].every(Number.isFinite), `Invalid area ${brawler.id}`); }
      for (const fighter of match.fighters) {
        assert.ok([fighter.x, fighter.y, fighter.hp, fighter.ammo, fighter.superCharge].every(Number.isFinite), `Invalid fighter ${brawler.id}`);
        for (const status of fighter.statuses) { statuses.add(status.source.Name); assert.ok([status.remaining, status.damage, status.healing, status.tick].every(Number.isFinite), `Invalid status ${brawler.id}`); }
      }
      assert.ok(match.bullets.length <= RULES.maxBullets);
    }
    report.cases.push({ id: brawler.id, skill: ultimate ? brawler.super.Name : brawler.weapon.Name, role: ultimate ? 'super' : 'weapon', accepted, projectiles: [...projectiles], areas: [...areas], statuses: [...statuses], peakProjectiles, peakAreas, unresolvedSkills: [...match.unresolvedSkills], unresolvedEffects: [...match.unresolvedEffects], damageDealt: match.player.damageDealt });
  }
  report.status = 'passed';
} catch (error) { report.status = 'failed'; report.failures.push(String(error)); throw error; }
finally { await writeFile(CONFIG.output, JSON.stringify(report, null, 2)); }
console.log(JSON.stringify({ status: report.status, cases: report.cases.length, unresolvedCases: report.cases.filter(row => { const r = row as { unresolvedSkills: string[]; unresolvedEffects: string[] }; return r.unresolvedSkills.length || r.unresolvedEffects.length; }).length, failures: report.failures }));
