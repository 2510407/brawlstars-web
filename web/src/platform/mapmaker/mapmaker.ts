import type { Arena, GameData, Mode, Row } from '../../game/core/types';
import { createMapDraft, planLocalArena, restoreMapDraft, setMapDraftTile, type MapDraft } from './map-draft';
import { withProfileCommitLock } from '../profile/profile-commit-lock';
import { nativePlacementNextMode, nativePlacementTransform, type NativePlacementMode } from './mapmaker-placement';
import { specialPaintRows, SPECIAL_PAINT_CODES } from './mapmaker-special-tiles';
import { springPlacementCodes } from './mapmaker-spring-placement';
import { nativeStrokeCells } from './mapmaker-stroke';
import { MapMakerObjectMove } from './mapmaker-object-move';
import { MapMakerValidationError, TELEPORT_LIMIT_TID, specialPlacementAtLimit, teleportSaveIssue } from './mapmaker-teleports';
import { isMapMakerModifierIndex } from './mapmaker-modifier-catalogue';
import { nativeModifierToggle } from './mapmaker-modifier-toggle';
import { savedMapMakerModifiers } from './mapmaker-modifier-selection';

export const MAPMAKER_POLICY = { storageKey: 'brawlstars.dev.mapmaker.v1', version: 2, nameUnits: 15, undoSteps: 100 } as const;
export interface MapEnvironment { key: string; environment: string; tid: string; mode: Mode; theme: string; template: string; sourceRow: number }
export interface MapMakerCatalogue {
  source: { apkSha256: string; build: GameData['build']; csvSha256: Record<string, string> };
  templates: Record<string, { name: string; rows: string[]; metadata: string[] }>;
  environments: MapEnvironment[];
  modes: Record<Mode, Row>;
  tiles: Row[];
  texts: { EN: Record<string, string>; FR: Record<string, string> };
}
export interface LocalMapRecord { id: string; name: string; environment: string; rows: readonly string[]; modifiers?: readonly number[] }
interface MapEnvelope { version: 1 | 2; build: string; templates: string; records: LocalMapRecord[] }
type MapStorage = Pick<Storage, 'getItem' | 'setItem'>;

export function mapTemplateArena(catalogue: MapMakerCatalogue, environment: MapEnvironment): Arena {
  const template = catalogue.templates[environment.template];
  if (!template?.rows.length || !catalogue.environments.some(row => row.key === environment.key)) throw new Error('Map template is unavailable');
  return { Name: template.name, Map: template.name, displayName: catalogue.texts.EN.TID_PLAYER_MAP_UNNAMED, LocationTheme: environment.theme, GameModeVariation: environment.mode, rows: [...template.rows] };
}

export function mapMakerGame(base: GameData, catalogue: MapMakerCatalogue, extra: Pick<GameData, 'themes' | 'environmentModels'> & { themePatches?: GameData['themes'] }): GameData {
  if (catalogue.source.build.version !== base.build.version || catalogue.source.build.sha !== base.build.sha) throw new Error('Map Maker catalogue belongs to a different build');
  const themes = [...base.themes];
  for (const theme of extra.themes) if (!themes.some(row => row.source.Name === theme.source.Name)) themes.push(theme);
  for (const patch of extra.themePatches ?? []) {
    const index = themes.findIndex(row => row.source.Name === patch.source.Name);
    if (index < 0) throw new Error(`Map Maker theme patch has no source owner: ${patch.source.Name}`);
    const original = themes[index];
    for (const [key, value] of Object.entries(original.source)) if (patch.source[key] !== value) throw new Error(`Map Maker theme source changed: ${patch.source.Name}/${key}`);
    for (const [key, value] of Object.entries(patch.models)) if (original.models[key] && original.models[key] !== value) throw new Error(`Map Maker theme model changed: ${patch.source.Name}/${key}`);
    themes[index] = { ...original, models: { ...original.models, ...patch.models } };
  }
  for (const environment of catalogue.environments) if (!themes.some(row => row.source.Name === environment.theme)) throw new Error(`Map Maker environment is not prepared: ${environment.theme}`);
  const maps = [...base.maps];
  for (const environment of catalogue.environments) {
    const arena = mapTemplateArena(catalogue, environment);
    if (maps.some(row => row.Name === arena.Name)) throw new Error('Map Maker template identity collides with a source location');
    maps.push(arena);
  }
  for (const [id, path] of Object.entries(extra.environmentModels)) if (base.environmentModels[id] && base.environmentModels[id] !== path) throw new Error(`Map Maker model identity changed: ${id}`);
  return { ...base, maps, themes, environmentModels: { ...base.environmentModels, ...extra.environmentModels } };
}

function mapName(value: unknown): string {
  if (typeof value !== 'string') throw new Error('Enter a map name');
  const name = value.trim();
  if (!name || name.length > MAPMAKER_POLICY.nameUnits || /[\u0000-\u001f\u007f]/.test(name)) throw new Error(`Enter a map name of 1-${MAPMAKER_POLICY.nameUnits} characters`);
  return name;
}
function rowsEqual(left: readonly string[], right: readonly string[]) { return left.length === right.length && left.every((row, index) => row === right[index]); }

export class MapArchive {
  private snapshot: string | null;
  private records: readonly LocalMapRecord[];
  constructor(readonly game: GameData, readonly catalogue: MapMakerCatalogue, private readonly storage: MapStorage = localStorage) {
    this.snapshot = storage.getItem(MAPMAKER_POLICY.storageKey);
    this.records = this.parse(this.snapshot);
  }
  get maps() { return this.records; }
  private parse(serialized: string | null): readonly LocalMapRecord[] {
    if (serialized === null) return Object.freeze([]);
    let value: MapEnvelope;
    try { value = JSON.parse(serialized) as MapEnvelope; } catch { throw new Error('Saved maps could not be read. Stored data was kept.'); }
    if (!value || ![1, MAPMAKER_POLICY.version].includes(value.version) || value.build !== this.game.build.sha || value.templates !== this.catalogue.source.csvSha256['csv_logic/map_templates.csv'] || !Array.isArray(value.records)) throw new Error('Saved maps belong to another build or have invalid data. Stored data was kept.');
    const ids = new Set<string>();
    return Object.freeze(value.records.map(record => {
      if (!record || typeof record.id !== 'string' || !/^[\w-]+$/.test(record.id) || ids.has(record.id)) throw new Error('Saved map identity is invalid');
      ids.add(record.id);
      const environment = this.catalogue.environments.find(row => row.key === record.environment);
      if (!environment || !Array.isArray(record.rows)) throw new Error('Saved map environment is unavailable');
      const draft = restoreMapDraft(this.game, environment.template, record.rows);
      const modifiers = savedMapMakerModifiers(value.version === 1 ? record.modifiers ?? [] : record.modifiers);
      return Object.freeze({ id: record.id, name: mapName(record.name), environment: environment.key, rows: Object.freeze([...draft.rows]), modifiers });
    }));
  }
  private async commit(next: readonly LocalMapRecord[]) {
    const expectedSnapshot = this.snapshot;
    const envelope: MapEnvelope = { version: MAPMAKER_POLICY.version, build: this.game.build.sha, templates: this.catalogue.source.csvSha256['csv_logic/map_templates.csv'], records: [...next] };
    const serialized = JSON.stringify(envelope), checked = this.parse(serialized);
    await withProfileCommitLock(MAPMAKER_POLICY.storageKey, () => {
      if (this.storage.getItem(MAPMAKER_POLICY.storageKey) !== expectedSnapshot) throw new Error('Saved maps changed during this operation. Reopen Map Maker before saving.');
      this.storage.setItem(MAPMAKER_POLICY.storageKey, serialized);
      this.snapshot = serialized; this.records = checked;
    });
  }
  async save(record: LocalMapRecord) {
    const checked = { ...record, modifiers: savedMapMakerModifiers(record.modifiers ?? []) };
    await this.commit([...this.records.filter(row => row.id !== record.id), checked]);
    return this.records.find(row => row.id === record.id)!;
  }
  async remove(id: string) {
    if (!this.records.some(row => row.id === id)) throw new Error('Saved map is unavailable');
    await this.commit(this.records.filter(row => row.id !== id));
  }
}

export class MapMakerSession {
  phase: 'list' | 'create' | 'edit' = 'list';
  environment: MapEnvironment;
  name: string;
  draft: MapDraft | null = null;
  record: LocalMapRecord | null = null;
  tile = '.';
  grid = true;
  placementMode: NativePlacementMode = 0;
  lastPaintNotice: typeof TELEPORT_LIMIT_TID | null = null;
  private undoStack: MapDraft[] = [];
  private redoStack: MapDraft[] = [];
  private baseline: readonly string[] = [];
  private stroke: MapDraft | null = null;
  private strokeLast: { x: number; y: number } | null = null;
  private objectMove: MapMakerObjectMove | null = null;
  private modifierSelection: readonly number[] = Object.freeze([]);
  private baselineModifiers: readonly number[] = Object.freeze([]);
  constructor(readonly game: GameData, readonly catalogue: MapMakerCatalogue, readonly archive: MapArchive) {
    if (!catalogue.environments.length) throw new Error('Map Maker has no source environments');
    this.environment = catalogue.environments[0]; this.name = catalogue.texts.EN.TID_PLAYER_MAP_UNNAMED;
  }
  get palette() {
    const source = this.game.themes.find(theme => theme.source.Name === this.environment.theme)?.source;
    if (!source) throw new Error('Map Maker palette theme is unavailable');
    const ordinary = this.catalogue.tiles.filter(row => {
      if (row.MapEditorVisible.toLowerCase() !== 'true' || row.TileCode.length !== 1 || row.TileCode === '-' || row.CustomSCW || !row.Name) return false;
      if (row.BaseExportName === 'wall2') {
        for (const key of ['Wall1Model', 'Wall1Submesh', 'Wall2Model', 'Wall2Submesh']) {
          if (typeof source[key] !== 'string') throw new Error(`Map Maker palette source field is unavailable: ${key}`);
        }
        return source.Wall1Model !== source.Wall2Model || source.Wall1Submesh !== source.Wall2Submesh;
      }
      return true;
    });
    return [...ordinary, ...specialPaintRows(this.catalogue.tiles, this.game.specialTileModels)];
  }
  get dirty() { return !!this.draft && (!this.record || this.name !== this.record.name || !rowsEqual(this.draft.rows, this.baseline)
    || this.modifierSelection.length !== this.baselineModifiers.length || this.modifierSelection.some((value, index) => value !== this.baselineModifiers[index])); }
  get modifiers() { return this.modifierSelection; }
  toggleModifier(index: number) {
    if (!this.draft || this.phase !== 'edit') throw new Error('No map is being edited');
    if (!isMapMakerModifierIndex(index)) throw new Error('Map Maker modifier is unavailable');
    const result = nativeModifierToggle({ index, contextPresent: true, uiByte: Number(this.modifierSelection.includes(index)), selection: this.modifierSelection });
    this.modifierSelection = Object.freeze(result.selection);
  }
  get canUndo() { return this.undoStack.length > 0; }
  get canRedo() { return this.redoStack.length > 0; }
  get movingObject() { return this.objectMove !== null; }
  beginObjectMove(x: number, y: number) {
    this.cancelObjectMove(); this.endStroke();
    if (!this.draft) return false;
    const selected = this.catalogue.tiles.find(row => (SPECIAL_PAINT_CODES[row.Name] ?? (row.CustomSCW ? '' : row.TileCode)) === this.tile);
    const move = new MapMakerObjectMove(this.game, this.draft, x, y, this.placementMode, { specialSelected: this.tile === 'g', traceAllowed: !selected?.CustomSCW });
    if (!move.active) return false;
    this.objectMove = move; this.draft = move.pickup.lifted;
    return true;
  }
  previewObjectMove(x: number, y: number) { return this.objectMove?.preview(x, y) ?? []; }
  initialObjectMovePreview() { return this.objectMove?.pickup.slots ?? []; }
  dropObjectMove(x: number, y: number) {
    const move = this.objectMove;
    if (!move) return null;
    const dropped = move.drop(x, y);
    this.objectMove = null; this.draft = move.pickup.before;
    this.change(dropped.draft); this.lastPaintNotice = dropped.notice;
    return dropped.result;
  }
  cancelObjectMove() {
    if (!this.objectMove) return false;
    this.draft = this.objectMove.pickup.before; this.objectMove = null;
    return true;
  }
  beginCreate() { this.cancelObjectMove(); this.endStroke(); this.phase = 'create'; this.record = null; this.draft = null; this.name = this.catalogue.texts.EN.TID_PLAYER_MAP_UNNAMED; }
  selectEnvironment(key: string) { const source = this.catalogue.environments.find(row => row.key === key); if (!source) throw new Error('Map Maker environment is unavailable'); this.environment = source; }
  create(name: string) {
    this.cancelObjectMove(); this.endStroke();
    this.name = mapName(name); this.record = null; this.draft = createMapDraft(this.game, this.environment.template); this.baseline = this.draft.rows; this.undoStack = []; this.redoStack = []; this.placementMode = 0; this.tile = '.'; this.phase = 'edit';
    this.modifierSelection = Object.freeze([]); this.baselineModifiers = this.modifierSelection;
  }
  open(record: LocalMapRecord) {
    this.cancelObjectMove(); this.endStroke();
    this.selectEnvironment(record.environment); this.record = record; this.name = record.name;
    this.draft = restoreMapDraft(this.game, this.environment.template, record.rows); this.baseline = this.draft.rows; this.undoStack = []; this.redoStack = []; this.placementMode = 0; this.tile = '.'; this.phase = 'edit';
    this.modifierSelection = savedMapMakerModifiers(record.modifiers ?? []); this.baselineModifiers = this.modifierSelection;
  }
  cyclePlacementMode() { this.cancelObjectMove(); this.placementMode = nativePlacementNextMode(this.placementMode) as NativePlacementMode; }
  beginStroke() { this.cancelObjectMove(); this.stroke = this.draft; this.strokeLast = null; }
  endStroke() { this.stroke = null; this.strokeLast = null; }
  private change(next: MapDraft) {
    if (!this.draft || rowsEqual(this.draft.rows, next.rows)) return;
    if (!this.stroke || this.stroke === this.draft) { this.undoStack.push(this.draft); if (this.undoStack.length > MAPMAKER_POLICY.undoSteps) this.undoStack.shift(); }
    this.draft = next; this.redoStack = [];
  }
  paint(x: number, y: number) {
    this.cancelObjectMove();
    this.lastPaintNotice = null;
    if (!this.draft) return false;
    if (!Number.isSafeInteger(x) || !Number.isSafeInteger(y)) throw new TypeError('Tile coordinates must be safe integers');
    const height = this.draft.rows.length, width = this.draft.rows[0].length;
    if (x < 0 || x >= width || y < 0 || y >= height) throw new RangeError('Tile coordinates are outside the source arena');
    if (!this.stroke) return this.paintCell(x, y);
    const cells = this.strokeLast ? nativeStrokeCells(this.strokeLast, { x, y }) : [{ x, y }];
    this.strokeLast = { x, y };
    let changed = false;
    for (const cell of cells) changed = this.paintCell(cell.x, cell.y) || changed;
    return changed;
  }
  private paintCell(x: number, y: number) {
    if (!this.draft) return false;
    const height = this.draft.rows.length, width = this.draft.rows[0].length;
    const previous = this.draft;
    let next = previous;
    const selected = this.palette.find(row => row.TileCode === this.tile);
    const spring = selected?.Name === 'SpringBoard';
    const springCodes = spring ? springPlacementCodes(previous.rows[y][x]) : null;
    const footprint2 = !!selected && /^(SpringBoard|Teleport[1-4]|Healing)$/.test(selected.Name);
    for (let branch = 0; branch < 4; branch++) {
      const point = nativePlacementTransform({ mode: this.placementMode, branch, width, height, x, y, footprint2, specialSelected: false });
      if (!point.accepted || /^\d$/.test(next.rows[point.y]?.[point.x] ?? '')) continue;
      if (next.rows[point.y]?.[point.x] === 'J') continue;
      if (footprint2 && ([next.rows[point.y]?.[point.x + 1], next.rows[point.y + 1]?.[point.x], next.rows[point.y + 1]?.[point.x + 1]].some(code => code === undefined || /^\d$/.test(code)))) continue;
      if (specialPlacementAtLimit(next.rows, this.tile)) { this.lastPaintNotice = TELEPORT_LIMIT_TID; continue; }
      next = setMapDraftTile(this.game, next, point.x, point.y, springCodes?.[branch] ?? this.tile);
    }
    this.change(next); return this.draft !== previous;
  }
  clear() { this.cancelObjectMove(); if (this.draft) this.change(createMapDraft(this.game, this.environment.template)); }
  undo() { this.cancelObjectMove(); const previous = this.undoStack.pop(); if (previous && this.draft) { this.redoStack.push(this.draft); this.draft = previous; } }
  redo() { this.cancelObjectMove(); const next = this.redoStack.pop(); if (next && this.draft) { this.undoStack.push(this.draft); this.draft = next; } }
  arena(): Arena {
    if (!this.draft) throw new Error('No map is being edited');
    const plan = planLocalArena(this.game, this.draft);
    return { ...plan.localArena, rows: [...plan.localArena.rows], displayName: this.name, modifierIndices: [...this.modifierSelection] };
  }
  async save() {
    if (this.objectMove) throw new Error('Finish moving the object before saving');
    if (!this.draft) throw new Error('No map is being edited');
    const issue = teleportSaveIssue(this.draft.rows);
    if (issue) throw new MapMakerValidationError(issue, this.catalogue.texts.EN[issue]);
    const savedDraft = this.draft;
    const savedModifiers = this.modifierSelection;
    const record = await this.archive.save({ id: this.record?.id ?? crypto.randomUUID(), name: mapName(this.name), environment: this.environment.key, rows: [...savedDraft.rows], modifiers: savedModifiers });
    this.record = record; this.baseline = savedDraft.rows; this.baselineModifiers = savedModifiers;
    return record;
  }
}
