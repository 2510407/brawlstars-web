import type { Row } from '../../game/core/types';
import type { LocalMapRecord, MapMakerSession } from '../../platform/mapmaker/mapmaker';
import { MapMakerValidationError } from '../../platform/mapmaker/mapmaker-teleports';
import { MapMakerGesture } from '../../platform/mapmaker/mapmaker-gesture';
import { mapDraftObjectAt } from '../../platform/mapmaker/mapmaker-objects';
import { ModelLibrary } from '../../render/actors/models';
import { MapMakerPreview } from '../../render/terrain/mapmaker-preview';
import { mapMakerCard, mapMakerCreate, mapMakerCreateCard, mapMakerEditor, mapMakerGalleryViewport, mapMakerPaletteButton, mapMakerRename } from './mapmaker-chrome';
import { layoutMapMakerCards } from './mapmaker-gallery-layout';
import { escape } from '../core/icons';
import { mapMakerGalleryHeader } from './mapmaker-gallery-header';
import { MAPMAKER_PALETTE, mapMakerPaletteBounds, mapMakerPaletteViewport } from './mapmaker-palette-layout';
import { viewport, type NativeAssets } from '../shell/native-assets';
import { NativeUI } from '../core/native';
import { MAPMAKER_MODIFIER_ROWS } from '../../platform/mapmaker/mapmaker-modifier-catalogue';
import { renderMapMakerModifiers } from './mapmaker-modifiers';

const STYLE = `<style>
.mapmaker-root{position:absolute;inset:0;z-index:1;color:#fff;font-family:inherit;--mapmaker-ui:var(--ui-scale,1)}
.mapmaker-scroll{position:absolute;left:0;right:0;overflow-x:auto;overflow-y:hidden;box-sizing:border-box}
.native-mapmaker [aria-disabled=true]{opacity:.6;cursor:wait}
.mapmaker-grid{position:relative;min-width:100%;height:100%}
.mapmaker-card{position:absolute;box-sizing:border-box}
.mapmaker-card>svg{position:relative;inset:auto;display:block;width:100%;height:auto;cursor:pointer;overflow:hidden}
.mapmaker-create-card{position:absolute;display:grid;place-items:center}
.mapmaker-create-card>svg{position:relative;inset:auto;width:100%;height:auto;cursor:pointer;overflow:hidden}
.mapmaker-editor{position:absolute;inset:0;overflow:hidden}
.mapmaker-stage{position:absolute;inset:0;touch-action:none}
.mapmaker-stage canvas{display:block;width:100%;height:100%;outline:0;touch-action:none}
.mapmaker-cell-grid{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}
.mapmaker-hud{position:absolute;inset:0;pointer-events:none}
.mapmaker-hud svg{pointer-events:none;overflow:visible}
.mapmaker-hud [data-action]{pointer-events:auto;cursor:pointer}
.mapmaker-palette-host{position:absolute;inset:0;pointer-events:none;z-index:5}
.mapmaker-palette{position:absolute;right:0;display:flex;gap:0;overflow-x:auto;overflow-y:hidden;pointer-events:auto}
.mapmaker-palette-item{position:relative;flex:none;cursor:pointer;pointer-events:auto}
.mapmaker-palette-item>svg{position:absolute;inset:0;width:100%;height:100%;overflow:visible;pointer-events:none}
.mapmaker-remove{position:absolute}
.mapmaker-name{box-sizing:border-box;width:100%;height:100%;border:0;background:transparent;color:#fff;text-align:center;font-weight:800;font-size:16px;outline:none}
.mapmaker-dialog{position:absolute;inset:0;z-index:10;display:grid;place-items:center;background:#050e25aa}
.mapmaker-dialog>svg{position:absolute;inset:0;width:100%;height:100%;max-width:none}
.mapmaker-card-menu{position:absolute;right:0;bottom:0;z-index:6;display:flex;flex-direction:column;gap:6px;max-height:calc(100% - 48px * var(--mapmaker-ui));overflow-y:auto}
.mapmaker-card-menu>svg{position:relative;inset:auto;width:calc(170px * var(--mapmaker-ui));height:auto}
.mapmaker-alert{position:absolute;left:50%;bottom:18px;transform:translateX(-50%);z-index:12;padding:8px 14px;background:#8a2e27;border:2px solid #ffd34e;border-radius:8px;font-weight:bold}
.mapmaker-empty{text-align:center;font-weight:800;text-shadow:0 2px #174879;padding:30px}
</style>`;

function text(value: unknown): string { return typeof value === 'string' ? value : String(value ?? ''); }

export class MapMakerView {
  private preview: MapMakerPreview | null = null;
  private frame = 0;
  private frameTime: number | null = null;
  private gridDirty = false;
  private terrainDirty = false;
  private noticeTimer: number | null = null;
  private saving = false;
  private disposed = false;
  private rendering = false;
  private strokePointer: number | null = null;
  private readonly gesture = new MapMakerGesture();
  private pointerHoldTimer: number | null = null;
  private pointerDownTime = 0;
  private panPointer: number | null = null;
  private lastPan = { x: 0, y: 0 };
  private pointerMoved = false;
  private menuId: string | null = null;
  private renameId: string | null = null;
  private renameName = '';
  private renameError = '';
  private notice: { title: string; message: string; kind?: 'modifiers'; confirm?: boolean; action?: string; detail?: { label: string; action: string } } | null = null;
  private noticeOriginAction: string | null = null;
  private modifiersLoad: object | null = null;
  private modifiersScroll = 0;
  private alert = '';
  private nameError = '';
  private tileThumbs = new Map<string, string | null>();
  private galleryScrollLeft = 0;
  private paletteScrollLeft = 0;
  private leaderboardToken: object = {};
  get leaderboardOwner() { return this.leaderboardToken; }
  private resizeObserver: ResizeObserver | null = null;
  private readonly onClickBound = (event: Event) => this.onClick(event as MouseEvent);
  private readonly onInputBound = (event: Event) => this.onInput(event as InputEvent);
  private readonly onPointerDownBound = (event: Event) => this.onPointerDown(event as PointerEvent);
  private readonly onPointerMoveBound = (event: Event) => this.onPointerMove(event as PointerEvent);
  private readonly onPointerUpBound = (event: Event) => this.onPointerUp(event as PointerEvent);
  private readonly onWheelBound = (event: Event) => this.onWheel(event as WheelEvent);
  private readonly onContextBound = (event: Event) => this.onContext(event as MouseEvent);
  private readonly onKeyBound = (event: Event) => this.onKey(event as KeyboardEvent);

  constructor(
    private readonly host: HTMLElement,
    private readonly assets: NativeAssets,
    private readonly session: MapMakerSession,
    private readonly library: ModelLibrary,
    private readonly onPlay: () => void,
    private readonly onExit: () => void,
    private readonly onSound: () => void = () => {},
    private readonly onLeaderboards?: () => void,
    private readonly onCancelPending?: () => boolean,
  ) {
    this.host.addEventListener('click', this.onClickBound);
    this.host.addEventListener('input', this.onInputBound);
    this.host.addEventListener('pointerdown', this.onPointerDownBound);
    this.host.addEventListener('pointermove', this.onPointerMoveBound);
    this.host.addEventListener('pointerup', this.onPointerUpBound);
    this.host.addEventListener('pointercancel', this.onPointerUpBound);
    this.host.addEventListener('lostpointercapture', this.onPointerUpBound);
    this.host.addEventListener('wheel', this.onWheelBound, { passive: false });
    this.host.addEventListener('contextmenu', this.onContextBound);
    this.host.addEventListener('keydown', this.onKeyBound);
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(this.host);
  }

  render() {
    if (this.disposed || this.rendering) return;
    this.rendering = true;
    const active = this.host.ownerDocument.activeElement as HTMLElement | null;
    const canvasWasFocused = active === this.preview?.canvas;
    const action = active?.dataset.action;
    const nativePath = active?.dataset.nativePath;
    const input = active?.id === 'mapmaker-name' || active?.id === 'mapmaker-rename';
    const inputId = active?.id;
    const inputStart = input ? (active as HTMLInputElement).selectionStart : null;
    const inputEnd = input ? (active as HTMLInputElement).selectionEnd : null;
    const scroll = this.host.querySelector<HTMLElement>('.mapmaker-scroll');
    if (scroll) this.galleryScrollLeft = scroll.scrollLeft;
    const paletteScroll = this.host.querySelector<HTMLElement>('.mapmaker-palette');
    if (paletteScroll) this.paletteScrollLeft = paletteScroll.scrollLeft;
    const modifiersScroll = this.host.querySelector<HTMLElement>('.mapmaker-modifiers-list');
    if (modifiersScroll) this.modifiersScroll = modifiersScroll.scrollTop;
    const canvas = this.preview?.canvas;
    if (canvas?.parentElement) { this.cancelPointerGesture(); canvas.remove(); }
    try {
      const { scale } = viewport();
      this.host.dataset.phase = this.session.phase;
      this.host.style.setProperty('--ui-scale', String(scale));
      this.host.innerHTML = `${this.assets.backdrop()}${STYLE}<main class="mapmaker-root">${this.session.phase === 'edit' ? this.editorHtml() : this.listHtml()}</main>`;
      const nextScroll = this.host.querySelector<HTMLElement>('.mapmaker-scroll');
      if (nextScroll) nextScroll.scrollLeft = this.galleryScrollLeft;
      const nextPaletteScroll = this.host.querySelector<HTMLElement>('.mapmaker-palette');
      if (nextPaletteScroll) nextPaletteScroll.scrollLeft = this.paletteScrollLeft;
      this.setBusy(this.saving);
      if (canvas) {
        const slot = this.host.querySelector<HTMLElement>('.mapmaker-stage');
        slot?.querySelector('canvas')?.remove();
        if (slot) slot.append(canvas);
        this.preview?.resize();
      } else if (this.session.phase === 'edit') this.createPreview();
      if (this.alert) this.renderAlert();
      if (this.renameId && this.assets.mapMaker) this.host.querySelector('.mapmaker-root')?.insertAdjacentHTML('beforeend', `<div class="mapmaker-dialog">${mapMakerRename(this.assets.mapMaker.native, this.assets, this.session.catalogue, this.renameName, this.renameError)}</div>`);
      if (input) {
        const replacement = this.host.querySelector<HTMLInputElement>(`#${inputId}`);
        replacement?.focus({ preventScroll: true });
        if (inputStart !== null && inputEnd !== null) replacement?.setSelectionRange(inputStart, inputEnd);
      } else if (action) {
        const replacement = [...this.host.querySelectorAll<HTMLElement>('[data-action]')].find(node => node.dataset.action === action && (!nativePath || node.dataset.nativePath === nativePath));
        replacement?.focus({ preventScroll: true });
      } else if (canvasWasFocused && canvas?.isConnected) canvas.focus({ preventScroll: true });
    } catch (error) { this.notice = { title: 'MAP MAKER UNAVAILABLE', message: this.errorMessage(error) }; }
    finally { this.rendering = false; }
    if (this.notice) this.renderNotice(action, nativePath);
    if (this.session.phase === 'edit' && this.preview) this.scheduleTerrainRender();
  }

  resize() {
    if (this.disposed) return;
    this.render();
    if (this.preview) this.scheduleTerrainRender();
  }

  leaderboardFailure(message: string) {
    this.noticeOriginAction = 'mapmaker:leaderboards';
    this.notice = { title: 'COULD NOT LOAD', message, detail: { label: 'RETRY', action: 'mapmaker:leaderboards' } };
    this.render();
    this.host.querySelector<HTMLElement>('[data-action="mapmaker:cancel-notice"]')?.focus({ preventScroll: true });
  }

  back(): boolean {
    if (this.disposed) return false;
    if (this.onCancelPending?.()) {
      this.host.querySelector<HTMLElement>('[data-action="mapmaker:leaderboards"]')?.focus({ preventScroll: true });
      return true;
    }
    if (this.saving) return true;
    if (this.session.movingObject) {
      this.cancelPointerGesture(); this.scheduleTerrainRender();
      this.preview?.canvas.focus({ preventScroll: true });
      return true;
    }
    this.leaderboardToken = {};
    if (this.renameId) { this.renameId = null; this.render(); return true; }
    if (this.notice) { this.dismissNotice(); return true; }
    if (this.menuId) {
      const action = `mapmaker:record-menu:${this.menuId}`;
      this.menuId = null; this.render();
      [...this.host.querySelectorAll<HTMLElement>('[data-action]')].find(node => node.dataset.action === action)?.focus({ preventScroll: true });
      return true;
    }
    if (this.session.phase === 'edit' && this.session.dirty) {
      const labels = this.assets.mapMaker?.catalogue.texts.EN ?? {};
      this.notice = { title: labels.TID_MAP_EDITOR_QUIT_TITLE ?? 'MAP EDITOR', message: labels.TID_MAP_EDITOR_QUIT_TEXT ?? 'Leave without saving?', confirm: true, action: 'mapmaker:discard' };
      this.render(); return true;
    }
    if (this.session.phase !== 'list') {
      this.releasePreview(); this.session.phase = 'list'; this.notice = null; this.nameError = ''; this.menuId = null; this.render(); return true;
    }
    this.onExit(); return true;
  }

  dispose() {
    this.cancelPointerGesture();
    if (this.disposed) return;
    this.disposed = true;
    this.modifiersLoad = null;
    this.cancelScheduledRender();
    if (this.noticeTimer !== null) window.clearTimeout(this.noticeTimer);
    this.preview?.dispose(); this.preview = null;
    this.resizeObserver?.disconnect(); this.resizeObserver = null;
    this.host.removeEventListener('click', this.onClickBound);
    this.host.removeEventListener('input', this.onInputBound);
    this.host.removeEventListener('pointerdown', this.onPointerDownBound);
    this.host.removeEventListener('pointermove', this.onPointerMoveBound);
    this.host.removeEventListener('pointerup', this.onPointerUpBound);
    this.host.removeEventListener('pointercancel', this.onPointerUpBound);
    this.host.removeEventListener('lostpointercapture', this.onPointerUpBound);
    this.host.removeEventListener('wheel', this.onWheelBound);
    this.host.removeEventListener('contextmenu', this.onContextBound);
    this.host.removeEventListener('keydown', this.onKeyBound);
  }

  private listHtml() {
    const native = this.assets.mapMaker?.native;
    if (!native || !this.assets.mapMaker) throw new Error('Map Maker native resources are unavailable');
    const catalogue = this.assets.mapMaker.catalogue;
    const create = this.session.phase === 'create' ? '' : this.createCard(native);
    const records = this.session.archive.maps;
    const bounds = native.sourceBounds(native.data.exports.event_info_editor), view = viewport(), scale = view.scale;
    const cardWidth = Math.ceil(bounds[2] - bounds[0]), cardHeight = Math.ceil(bounds[3] - bounds[1]);
    const gallery = mapMakerGalleryViewport(native, view.height);
    const layout = layoutMapMakerCards(Array.from({ length: records.length + 1 }, () => [cardWidth, cardHeight] as const), gallery.height);
    const style = (index: number) => `left:${(layout.positions[index].x + bounds[0]) * scale}px;top:${(layout.positions[index].y + bounds[1]) * scale}px;width:${cardWidth * scale}px;height:${cardHeight * scale}px`;
    const cards = records.map((record, index) => {
      const environment = catalogue.environments.find(row => row.key === record.environment);
      if (!environment) return '';
      return `<article class="mapmaker-card" data-action="mapmaker:open:${record.id}" role="button" tabindex="0" aria-label="Open ${escape(record.name)}" style="${style(index + 1)}">${mapMakerCard(native, this.assets, catalogue, record, environment)}${this.menuId === record.id ? `<div class="mapmaker-card-menu">${this.contextButton(this.assets.texts.TID_BATTLE, `mapmaker:play:${record.id}`)}${this.contextButton(catalogue.texts.EN.TID_MAP_EDITOR_RENAME_MAP_TITLE, `mapmaker:rename:${record.id}`)}${this.contextButton(catalogue.texts.EN.TID_MAP_EDITOR_MAP_DELETE_TITLE, `mapmaker:delete:${record.id}`, true)}</div>` : ''}</article>`;
    }).join('');
    const body = this.session.phase === 'create'
      ? `<div class="mapmaker-dialog">${mapMakerCreate(native, this.assets, catalogue, this.session.environment, this.session.name, this.nameError)}</div>`
      : `<div class="mapmaker-scroll" style="top:${gallery.top * scale}px;height:${gallery.height * scale}px"><div class="mapmaker-grid" style="width:${Math.max(view.width, layout.extent[0]) * scale}px"><div class="mapmaker-create-card" data-action="mapmaker:new" role="button" tabindex="0" aria-label="${escape(catalogue.texts.EN.TID_PLAYER_MAP_SLOT_CREATE_NEW_TITLE)}" style="${style(0)}">${create}</div>${cards}</div></div>`;
    return `${mapMakerGalleryHeader(native, this.assets, view.width)}<section class="mapmaker-list">${body}</section>`;
  }

  private contextButton(label: string, action: string, negative = false) {
    const native = this.assets.ui, path = `popup_generic/${negative ? 'button_no' : 'button_yes'}`;
    const node = native.describe('popup_generic', 2).find(item => item.path === path);
    if (!node) throw new Error('Map action button is unavailable');
    const alias = 'mapmaker_context_button', source = new NativeUI({ ...native.data, exports: { ...native.data.exports, [alias]: node.id } });
    const [left, top, right, bottom] = source.sourceBounds(node.id), state = this.assets.state(source, alias);
    state.text.set(`${alias}/txt`, label); state.actions.set(alias, action);
    return source.render(Math.ceil(right - left), Math.ceil(bottom - top), [{ name: alias, x: -left, y: -top }], state);
  }

  private createCard(native: import('../core/native').NativeUI) {
    if (!this.assets.mapMaker) throw new Error('Map Maker card resources are unavailable');
    return mapMakerCreateCard(native, this.assets.mapMaker.catalogue, this.assets.mapMaker.banners);
  }

  private editorHtml() {
    const draft = this.session.draft;
    if (!draft || !this.assets.mapMaker) throw new Error('Map draft is unavailable');
    const catalogue = this.assets.mapMaker.catalogue;
    return `<section class="mapmaker-editor"><div class="mapmaker-stage"><canvas class="mapmaker-canvas" tabindex="-1" aria-label="Map editor canvas"></canvas></div><div class="mapmaker-hud">${mapMakerEditor(this.assets.mapMaker.native, this.assets, catalogue, this.session)}</div>${this.paletteHtml()}</section>`;
  }

  private paletteHtml() {
    if (!this.assets.mapMaker) throw new Error('Map Maker palette resources are unavailable');
    const native = this.assets.mapMaker.native, view = viewport(), palette = mapMakerPaletteViewport(native, view.height);
    let remove = '';
    const tiles = this.session.palette.map((tile: Row) => {
      const isRemove = tile.TileCode === '.', root = isRemove ? 'map_editor_remove_button' : 'map_editor_tile_button';
      const bounds = mapMakerPaletteBounds(native, root);
      const label = isRemove ? this.session.catalogue.texts.EN.TID_MAP_EDITOR_BUTTON_REMOVE : tile.Name;
      const left = isRemove ? `left:${(palette.removeX + bounds[0]) * view.scale}px;` : '';
      const top = isRemove ? palette.removeY + bounds[1] : MAPMAKER_PALETTE.itemY + bounds[1];
      const style = `${left}top:${top * view.scale}px;width:${(bounds[2] - bounds[0]) * view.scale}px;height:${(bounds[3] - bounds[1]) * view.scale}px`;
      const svg = mapMakerPaletteButton(native, tile, this.session.tile === tile.TileCode, this.tileThumbs.get(tile.TileCode) ?? undefined, isRemove ? label : '');
      const html = `<div class="mapmaker-palette-item${isRemove ? ' mapmaker-remove' : ''}" role="button" tabindex="0" aria-label="${escape(label)}" aria-pressed="${this.session.tile === tile.TileCode}" data-action="mapmaker:tile:${escape(tile.TileCode)}" style="${style}">${svg}</div>`;
      if (isRemove) { remove = html; return ''; }
      return html;
    }).join('');
    return `<div class="mapmaker-palette-host">${remove}<nav class="mapmaker-palette" aria-label="Tile palette" style="left:${palette.left * view.scale}px;top:${palette.top * view.scale}px;height:${palette.height * view.scale}px">${tiles}</nav></div>`;
  }

  private createPreview() {
    if (!this.assets.mapMaker || !this.session.draft) return;
    const canvas = this.host.querySelector<HTMLCanvasElement>('.mapmaker-canvas');
    if (!canvas) return;
    try {
      this.preview = new MapMakerPreview(canvas, this.library, this.assets.mapMaker.game);
      this.preview.setArena(this.session.arena());
      this.createPaletteThumbs();
      this.renderPalette();
      this.scheduleTerrainRender();
    } catch (error) { this.showError('MAP PREVIEW ERROR', this.errorMessage(error)); }
  }

  private createPaletteThumbs() {
    if (!this.preview) return;
    for (const tile of this.session.palette) {
      if (this.tileThumbs.has(tile.TileCode)) continue;
      this.tileThumbs.set(tile.TileCode, this.preview.thumbnail(tile.TileCode, 72));
    }
  }

  private renderPalette() {
    const host = this.host.querySelector<HTMLElement>('.mapmaker-palette-host');
    if (!host || !this.assets.mapMaker) return;
    this.paletteScrollLeft = this.host.querySelector<HTMLElement>('.mapmaker-palette')?.scrollLeft ?? this.paletteScrollLeft;
    host.outerHTML = this.paletteHtml();
    const scroll = this.host.querySelector<HTMLElement>('.mapmaker-palette');
    if (scroll) scroll.scrollLeft = this.paletteScrollLeft;
  }

  private releasePreview() {
    this.cancelPointerGesture();
    this.cancelScheduledRender();
    this.preview?.dispose(); this.preview = null;
    this.tileThumbs.clear(); this.terrainDirty = false;
  }

  private onClick(event: MouseEvent) {
    const target = event.target as Element | null;
    const button = target?.closest<HTMLElement>('[data-action]');
    if (!button) return;
    if (button.classList.contains('mapmaker-card') && target?.closest('.mapmaker-card-menu')) return;
    let action = button.dataset.action ?? '';
    if (action === 'close') action = 'mapmaker:back';
    if (action === 'lobby') action = 'mapmaker:home';
    if (!action.startsWith('mapmaker:')) return;
    event.preventDefault(); event.stopPropagation();
    if (this.saving) return;
    if (this.notice && !button.closest('[data-mapmaker-notice]')) return;
    this.onSound();
    const [kind, ...parts] = action.slice(9).split(':');
    if (kind !== 'leaderboards') this.leaderboardToken = {};
    try {
      if (kind === 'new') { this.session.beginCreate(); this.nameError = ''; this.render(); this.host.querySelector<HTMLInputElement>('#mapmaker-name')?.focus({ preventScroll: true }); }
      else if (kind === 'back') this.back();
      else if (kind === 'home') this.onExit();
      else if (kind === 'leaderboards') {
        if (this.onLeaderboards) { this.notice = null; this.noticeOriginAction = null; this.render(); this.onLeaderboards(); return; }
        this.noticeOriginAction = 'mapmaker:leaderboards';
        this.showError(this.assets.texts.TID_LEADERBOARD_TITLE, 'This section is not available in this client yet.');
        this.host.querySelector<HTMLElement>('[data-action="mapmaker:cancel-notice"]')?.focus({ preventScroll: true });
      }
      else if (kind === 'confirm') this.createDraft();
      else if (kind === 'environment-next' || kind === 'environment-prev') this.cycleEnvironment(kind.endsWith('next') ? 1 : -1);
      else if (kind === 'mode-next' || kind === 'mode-prev') this.cycleMode(kind.endsWith('next') ? 1 : -1);
      else if (kind === 'tile') { this.session.tile = parts.join(':'); this.render(); }
      else if (kind === 'clear') { this.session.clear(); this.refreshEditor(); }
      else if (kind === 'undo') { this.session.undo(); this.refreshEditor(); }
      else if (kind === 'redo') { this.session.redo(); this.refreshEditor(); }
      else if (kind === 'save') void this.save();
      else if (kind === 'quit') this.back();
      else if (kind === 'grid') { this.session.grid = !this.session.grid; this.refreshEditor(); }
      else if (kind === 'placement') { this.session.cyclePlacementMode(); this.render(); }
      else if (kind === 'modifiers') {
        void this.openModifiers();
      }
      else if (kind === 'modifier-toggle' && this.notice?.kind === 'modifiers' && this.assets.mapMakerModifiers) {
        this.session.toggleModifier(Number(parts[0])); this.renderNotice(action);
      }
      else if (kind === 'cancel-modifiers') this.dismissNotice();
      else if (kind === 'open') { const record = this.findRecord(parts.join(':')); if (record) { this.session.open(record); this.menuId = null; this.render(); } }
      else if (kind === 'record-menu') { this.menuId = this.menuId === parts.join(':') ? null : parts.join(':'); this.render(); }
      else if (kind === 'play') this.playRecord(parts.join(':'));
      else if (kind === 'delete') this.confirmDelete(parts.join(':'));
      else if (kind === 'delete-confirm') void this.deleteRecord(parts.join(':'));
      else if (kind === 'rename') { const record = this.findRecord(parts.join(':')); if (!record) throw new Error('Saved map is unavailable'); this.renameId = record.id; this.renameName = record.name; this.renameError = ''; this.render(); this.host.querySelector<HTMLInputElement>('#mapmaker-rename')?.focus(); }
      else if (kind === 'rename-cancel') { this.renameId = null; this.render(); }
      else if (kind === 'rename-confirm') void this.renameRecord();
      else if (kind === 'discard') { this.notice = null; this.releasePreview(); this.session.phase = 'list'; this.nameError = ''; this.render(); }
      else if (kind === 'cancel-notice') this.dismissNotice();
      else if (kind === 'play-draft') this.playDraft();
    } catch (error) { this.showError('MAP MAKER ERROR', this.errorMessage(error)); }
  }

  private onInput(event: InputEvent) {
    if ((event.target as HTMLElement).id === 'mapmaker-rename') { this.renameName = (event.target as HTMLInputElement).value; return; }
    const input = (event.target as HTMLElement | null)?.closest<HTMLInputElement>('#mapmaker-name');
    if (!input || !this.session.phase.includes('create')) return;
    this.session.name = input.value;
    this.nameError = '';
  }

  private createDraft() {
    const input = this.host.querySelector<HTMLInputElement>('#mapmaker-name');
    try { this.session.create(input?.value ?? this.session.name); this.nameError = ''; this.tileThumbs.clear(); this.render(); }
    catch (error) { this.nameError = this.errorMessage(error); this.render(); this.host.querySelector<HTMLInputElement>('#mapmaker-name')?.focus({ preventScroll: true }); }
  }

  private cycleEnvironment(delta: number) {
    const environments = this.assets.mapMaker!.catalogue.environments.filter(row => row.mode === this.session.environment.mode);
    const index = environments.findIndex(row => row.key === this.session.environment.key);
    this.session.selectEnvironment(environments[(index + delta + environments.length) % environments.length].key);
    this.render();
  }

  private cycleMode(delta: number) {
    const envs = this.assets.mapMaker!.catalogue.environments;
    const modes = [...new Set(envs.map(row => row.mode))];
    const index = modes.indexOf(this.session.environment.mode);
    const mode = modes[(index + delta + modes.length) % modes.length];
    this.session.selectEnvironment(envs.find(row => row.mode === mode)!.key);
    this.render();
  }

  private async save() {
    if (this.saving || this.notice) return;
    this.cancelPointerGesture();
    this.saving = true;
    this.setBusy(true);
    try {
      await this.session.save(); if (this.disposed) return;
      this.alert = this.assets.mapMaker!.catalogue.texts.EN.TID_MAP_EDITOR_SAVE_OK; this.refreshEditor();
      if (this.noticeTimer !== null) clearTimeout(this.noticeTimer);
      this.noticeTimer = window.setTimeout(() => { this.alert = ''; this.host.querySelector('.mapmaker-alert')?.remove(); this.noticeTimer = null; }, 2200);
    } catch (error) {
      if (error instanceof MapMakerValidationError) this.showSourceAlert(error.message);
      else this.showError(this.session.catalogue.texts.EN.TID_MAP_EDITOR_SAVE_ERROR, this.errorMessage(error), 'mapmaker:save');
    }
    finally { this.saving = false; this.setBusy(false); }
  }

  private setBusy(value: boolean) {
    if (value) this.host.setAttribute('aria-busy', 'true'); else this.host.removeAttribute('aria-busy');
    for (const node of this.host.querySelectorAll<HTMLElement>('[data-action]')) {
      if (value) node.setAttribute('aria-disabled', 'true'); else node.removeAttribute('aria-disabled');
    }
  }

  private showSourceAlert(message: string) {
    this.alert = message; this.host.querySelector('.mapmaker-alert')?.remove(); this.renderAlert();
    if (this.noticeTimer !== null) clearTimeout(this.noticeTimer);
    this.noticeTimer = window.setTimeout(() => { this.alert = ''; this.host.querySelector('.mapmaker-alert')?.remove(); this.noticeTimer = null; }, 2200);
  }

  private findRecord(id: string): LocalMapRecord | undefined { return this.session.archive.maps.find(record => record.id === id); }
  private playRecord(id: string) {
    const record = this.findRecord(id); if (!record) throw new Error('Saved map is unavailable');
    this.session.open(record); this.menuId = null; this.onPlay();
  }
  private playDraft() { this.cancelPointerGesture(); if (!this.session.draft) return; this.onPlay(); }

  private confirmDelete(id: string) {
    const record = this.findRecord(id); if (!record) throw new Error('Saved map is unavailable');
    const labels = this.assets.mapMaker!.catalogue.texts.EN;
    this.notice = { title: labels.TID_MAP_EDITOR_MAP_DELETE_TITLE, message: labels.TID_MAP_EDITOR_MAP_DELETE_TEXT.replace('<NAME>', record.name), confirm: true, action: `mapmaker:delete-confirm:${id}` };
    this.render();
  }

  private async deleteRecord(id: string) {
    if (this.saving) return;
    this.saving = true; this.setBusy(true);
    try { await this.session.archive.remove(id); if (this.disposed) return; this.notice = null; this.menuId = null; this.render(); }
    catch (error) { this.showError(this.session.catalogue.texts.EN.TID_MAP_EDITOR_MAP_DELETE_ERROR, this.errorMessage(error)); }
    finally { this.saving = false; this.setBusy(false); }
  }

  private async renameRecord() {
    const record = this.renameId ? this.findRecord(this.renameId) : undefined;
    if (!record || this.saving) return;
    this.saving = true; this.setBusy(true);
    try { await this.session.archive.save({ ...record, name: this.renameName }); if (this.disposed) return; this.renameId = null; this.menuId = null; this.render(); }
    catch (error) { this.renameError = this.errorMessage(error); if (!this.disposed) this.render(); }
    finally { this.saving = false; this.setBusy(false); }
  }

  private refreshEditor() {
    if (this.session.phase !== 'edit') return;
    this.render();
    if (this.preview) {
      try { this.preview.setArena(this.session.arena()); this.scheduleTerrainRender(); }
      catch (error) { this.showError('MAP PREVIEW ERROR', this.errorMessage(error)); }
    }
  }

  private onPointerDown(event: PointerEvent) {
    if (this.saving || this.notice) return;
    const canvas = this.preview?.canvas;
    if (!canvas || event.target !== canvas) return;
    if (this.strokePointer !== null || this.panPointer !== null) return;
    canvas.focus({ preventScroll: true });
    if (event.button === 1 || event.button === 2) {
      event.preventDefault(); this.panPointer = event.pointerId; this.lastPan = { x: event.clientX, y: event.clientY }; this.pointerMoved = false; canvas.setPointerCapture(event.pointerId); return;
    }
    if (event.button !== 0 || !this.session.draft) return;
    this.strokePointer = event.pointerId; this.pointerMoved = false; canvas.setPointerCapture(event.pointerId);
    this.pointerDownTime = performance.now();
    this.gesture.begin({ x: event.clientX, y: event.clientY }, this.pointerCell(event.clientX, event.clientY), viewport().scale);
    this.pointerHoldTimer = window.setTimeout(() => {
      this.pointerHoldTimer = null;
      if (this.disposed || !this.preview || this.session.phase !== 'edit' || this.strokePointer === null) return;
      const point = this.gesture.point, cell = this.pointerCell(point.x, point.y);
      const elapsed = (performance.now() - this.pointerDownTime) / 1000;
      if (!cell || !this.session.draft || !this.gesture.canHold(elapsed)) return;
      const selected = this.session.palette.find(row => row.TileCode === this.session.tile);
      const owner = mapDraftObjectAt(this.session.draft, cell.x, cell.y);
      const action = this.gesture.hold(elapsed, !!selected && !selected.CustomSCW, !owner && this.session.draft.rows[cell.y]?.[cell.x] === '.');
      if (action.kind === 'trace') { this.session.beginStroke(); this.paintAt(action.point.x, action.point.y); }
      else if (this.session.beginObjectMove(cell.x, cell.y)) {
        this.gesture.holdObject(elapsed, true);
        this.preview.setObjectPreview(this.session.initialObjectMovePreview());
        this.terrainDirty = true; this.scheduleTerrainRender();
      }
    }, 201);
  }

  private onPointerMove(event: PointerEvent) {
    if (event.pointerId === this.panPointer && this.preview) {
      const dx = event.clientX - this.lastPan.x, dy = event.clientY - this.lastPan.y;
      if (dx || dy) this.pointerMoved = true;
      this.preview.pan(dx, dy); this.lastPan = { x: event.clientX, y: event.clientY }; this.scheduleTerrainRender();
    } else if (event.pointerId === this.strokePointer && this.preview) {
      const action = this.gesture.move({ x: event.clientX, y: event.clientY }, this.pointerCell(event.clientX, event.clientY));
      if (action.kind === 'trace') this.paintAt(action.point.x, action.point.y);
      else if (action.kind === 'object') this.previewObjectAt(action.point.x, action.point.y);
      else if (action.kind === 'pan') { this.clearPointerHold(); this.preview.pan(action.dx, action.dy); this.pointerMoved = true; this.scheduleTerrainRender(); }
    }
  }

  private onPointerUp(event: PointerEvent) {
    if (event.pointerId === this.strokePointer) {
      this.clearPointerHold(); this.strokePointer = null;
      const action = this.gesture.end(event.type !== 'pointerup', { x: event.clientX, y: event.clientY });
      if (action.kind === 'tap') { this.session.beginStroke(); this.paintAt(action.point.x, action.point.y); }
      else if (action.kind === 'drop') {
        const cell = this.pointerCell(action.point.x, action.point.y, false);
        if (cell) this.session.dropObjectMove(cell.x, cell.y); else this.session.cancelObjectMove();
        this.preview?.setObjectPreview([]); this.terrainDirty = true; this.scheduleTerrainRender();
        if (this.session.lastPaintNotice) this.showSourceAlert(this.session.catalogue.texts.EN[this.session.lastPaintNotice]);
      } else if (this.session.cancelObjectMove()) {
        this.preview?.setObjectPreview([]); this.terrainDirty = true; this.scheduleTerrainRender();
      }
      this.session.endStroke();
    }
    if (event.pointerId === this.panPointer) { this.panPointer = null; if (!this.pointerMoved && event.button === 2) this.menuId = null; }
  }

  private pointerCell(clientX: number, clientY: number, bounded = true) {
    const point = this.preview?.pick(clientX, clientY, bounded);
    return point ? { x: Math.floor(point.x), y: Math.floor(point.y) } : null;
  }

  private clearPointerHold() {
    if (this.pointerHoldTimer !== null) window.clearTimeout(this.pointerHoldTimer);
    this.pointerHoldTimer = null;
  }

  private cancelPointerGesture() {
    const pointer = this.strokePointer ?? this.panPointer;
    this.strokePointer = null; this.panPointer = null;
    this.clearPointerHold(); this.gesture.end(true); this.session.endStroke();
    if (this.session.cancelObjectMove()) this.terrainDirty = true;
    this.preview?.setObjectPreview([]);
    const canvas = this.preview?.canvas;
    if (pointer !== null && canvas?.hasPointerCapture(pointer)) canvas.releasePointerCapture(pointer);
  }

  private paintAt(clientX: number, clientY: number) {
    if (this.saving || this.notice) return;
    const cell = this.preview?.pick(clientX, clientY);
    if (!cell) return;
    const changed = this.session.paint(Math.floor(cell.x), Math.floor(cell.y));
    if (changed) { this.terrainDirty = true; this.scheduleTerrainRender(); }
    if (this.session.lastPaintNotice) this.showSourceAlert(this.session.catalogue.texts.EN[this.session.lastPaintNotice]);
  }

  private previewObjectAt(clientX: number, clientY: number) {
    const cell = this.pointerCell(clientX, clientY, false);
    this.preview?.setObjectPreview(cell ? this.session.previewObjectMove(cell.x, cell.y) : []);
    this.scheduleTerrainRender();
  }

  private onWheel(event: WheelEvent) {
    if (!this.preview || !this.preview.canvas.contains(event.target as Node)) return;
    event.preventDefault(); this.preview.zoom(Math.exp(-event.deltaY * 0.001), event.clientX, event.clientY); this.scheduleTerrainRender();
  }

  private onContext(event: MouseEvent) {
    if (event.target === this.preview?.canvas) event.preventDefault();
  }

  private onKey(event: KeyboardEvent) {
    if (event.key === 'Tab' && this.notice) {
      const buttons = [...this.host.querySelectorAll<HTMLElement>('[data-mapmaker-notice] [data-action]')].filter(node => node.getAttribute('aria-disabled') !== 'true');
      if (buttons.length) {
        const index = buttons.indexOf(this.host.ownerDocument.activeElement as HTMLElement);
        const next = index < 0 ? (event.shiftKey ? buttons.length - 1 : 0) : (index + (event.shiftKey ? -1 : 1) + buttons.length) % buttons.length;
        event.preventDefault(); event.stopPropagation(); buttons[next].focus({ preventScroll: true }); return;
      }
    }
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); this.back(); }
    else if ((event.key === 'Enter' || event.key === ' ') && event.target instanceof Element && !event.target.closest('input,textarea,[contenteditable="true"]')) {
      const action = event.target.closest('[data-action]');
      if (action && this.host.contains(action)) { event.preventDefault(); event.stopPropagation(); action.dispatchEvent(new MouseEvent('click', { bubbles: true })); }
      else if (event.key === ' ' && this.preview) event.preventDefault();
    }
    else if (event.key === ' ' && this.preview) event.preventDefault();
  }

  private scheduleTerrainRender() {
    this.gridDirty = true;
    this.queueTerrainFrame();
  }

  private queueTerrainFrame() {
    if (!this.preview || this.frame || this.disposed) return;
    this.frame = requestAnimationFrame(time => {
      this.frame = 0;
      try {
        const dt = this.frameTime === null ? 0 : Math.min(0.1, Math.max(0, (time - this.frameTime) / 1000));
        this.frameTime = time;
        if (this.terrainDirty && this.preview) { this.preview.setArena(this.session.arena()); this.terrainDirty = false; }
        this.preview?.render(dt);
        if (this.gridDirty) { this.renderGrid(); this.gridDirty = false; }
        if (this.preview?.animated) this.queueTerrainFrame();
        else this.frameTime = null;
      } catch (error) { this.showError('MAP PREVIEW ERROR', this.errorMessage(error)); }
    });
  }

  private renderGrid() {
    this.host.querySelector('.mapmaker-cell-grid')?.remove();
    const preview = this.preview, draft = this.session.draft;
    if (!preview || !draft || !this.session.grid) return;
    const rect = preview.canvas.getBoundingClientRect(), width = draft.rows[0].length, height = draft.rows.length;
    const line = (x1: number, y1: number, x2: number, y2: number) => {
      const from = preview.project(x1, y1), to = preview.project(x2, y2);
      return from && to ? `M${from.x - rect.left},${from.y - rect.top}L${to.x - rect.left},${to.y - rect.top}` : '';
    };
    const paths: string[] = [];
    for (let x = 0; x <= width; x++) paths.push(line(x, 0, x, height));
    for (let y = 0; y <= height; y++) paths.push(line(0, y, width, y));
    this.host.querySelector('.mapmaker-stage')?.insertAdjacentHTML('beforeend', `<svg class="mapmaker-cell-grid" viewBox="0 0 ${rect.width} ${rect.height}" aria-hidden="true"><path d="${paths.join('')}" fill="none" stroke="white" stroke-opacity="0.2" stroke-width="1" /></svg>`);
  }

  private cancelScheduledRender() { if (this.frame) cancelAnimationFrame(this.frame); this.frame = 0; this.frameTime = null; this.gridDirty = false; }

  private dismissNotice() {
    const action = this.noticeOriginAction;
    const modifiers = this.notice?.kind === 'modifiers';
    this.modifiersLoad = null;
    this.notice = null; this.noticeOriginAction = null;
    if (modifiers) this.host.querySelector('[data-mapmaker-notice]')?.remove();
    else this.render();
    const target = action ? [...this.host.querySelectorAll<HTMLElement>('[data-action]')].find(node => node.dataset.action === action) : this.preview?.canvas;
    target?.focus({ preventScroll: true });
  }

  private showError(title: string, message: string, originAction?: string) {
    const active = this.host.ownerDocument.activeElement as HTMLElement | null;
    this.noticeOriginAction = originAction ?? this.noticeOriginAction ?? active?.closest<HTMLElement>('[data-action]')?.dataset.action ?? null;
    this.notice = { title, message }; if (!this.disposed) this.render();
  }
  private errorMessage(error: unknown) { return error instanceof Error ? error.message : text(error); }

  private async openModifiers() {
    if (this.session.phase !== 'edit' || !this.session.draft) return;
    this.cancelPointerGesture(); this.session.endStroke();
    const token = {};
    this.modifiersLoad = token; this.modifiersScroll = 0;
    this.noticeOriginAction = 'mapmaker:modifiers';
    this.notice = { kind: 'modifiers', title: this.assets.texts.TID_MAP_EDITOR_MODIFIERS_TITLE, message: 'LOADING' };
    this.renderNotice();
    try {
      await this.assets.ensureMapMakerModifiers();
      if (this.disposed || this.modifiersLoad !== token || this.notice?.kind !== 'modifiers') return;
      this.modifiersLoad = null;
      this.renderNotice();
    } catch (error) {
      if (this.disposed || this.modifiersLoad !== token || this.notice?.kind !== 'modifiers') return;
      this.modifiersLoad = null;
      this.notice = { title: 'COULD NOT LOAD', message: this.errorMessage(error), detail: { label: 'RETRY', action: 'mapmaker:modifiers' } };
      this.renderNotice();
    }
  }

  private renderModifiers(preferredAction?: string) {
    const { width, height, scale } = viewport();
    const result = renderMapMakerModifiers({ native: this.assets.mapMakerModifiers!, texts: this.assets.texts,
      rows: MAPMAKER_MODIFIER_ROWS, selected: this.session.modifiers, viewportWidth: width, viewportHeight: height });
    this.host.querySelector('.mapmaker-root')?.insertAdjacentHTML('beforeend', `<div class="mapmaker-dialog" data-mapmaker-notice data-mapmaker-modifiers role="dialog" aria-modal="true" aria-label="${escape(this.notice!.title)}"><div style="position:absolute;left:0;top:0;width:${width}px;height:${height}px;transform-origin:top left;transform:scale(${scale})">${result.html}</div></div>`);
    const popup = this.host.querySelector<HTMLElement>('[data-mapmaker-modifiers]')!;
    const actions = [...popup.querySelectorAll<HTMLElement>('[data-action]')];
    for (const binding of result.bindings) {
      const node = actions.find(node => node.dataset.action === binding.action);
      if (!node) throw new Error(`Modifier source action is missing: ${binding.action}`);
      node.setAttribute('role', binding.role); node.setAttribute('aria-checked', String(binding.checked)); node.setAttribute('aria-label', binding.label);
    }
    const scroll = popup.querySelector<HTMLElement>('.mapmaker-modifiers-list');
    if (scroll) scroll.scrollTop = this.modifiersScroll;
    const target = actions.find(node => node.dataset.action === preferredAction)
      ?? actions.find(node => node.dataset.action === 'mapmaker:cancel-modifiers');
    target?.focus({ preventScroll: true });
  }

  private renderNotice(preferredAction?: string, preferredPath?: string) {
    const notice = this.notice!;
    const previous = this.host.querySelector<HTMLElement>('[data-mapmaker-notice]');
    const scroll = previous?.querySelector<HTMLElement>('.mapmaker-modifiers-list');
    if (scroll) this.modifiersScroll = scroll.scrollTop;
    previous?.remove();
    if (notice.kind === 'modifiers' && this.assets.mapMakerModifiers) { this.renderModifiers(preferredAction); return; }
    const modifiers = notice.kind === 'modifiers';
    const native = modifiers ? this.assets.mapMaker!.native : this.assets.ui;
    const root = modifiers ? 'popup_editor_modifier' : 'popup_generic';
    const state = this.assets.state(native, root);
    state.text.set(`${root}/title_txt`, notice.title);
    state.text.set(`${root}/txt`, notice.message);
    state.actions.set(`${root}/button_close`, 'mapmaker:cancel-notice');
    if (!modifiers) {
      for (const name of ['button_no', 'button_yes', 'button_negative']) state.hidden.add(`${root}/${name}`);
      state.text.set(`${root}/button_ok/txt`, 'OK');
      state.actions.set(`${root}/button_ok`, 'mapmaker:cancel-notice');
    }
    if (notice.detail) {
      state.hidden.delete(`${root}/button_yes`);
      state.text.set(`${root}/button_yes/txt`, notice.detail.label);
      state.actions.set(`${root}/button_yes`, notice.detail.action);
    }
    if (notice.confirm) {
      state.hidden.add(`${root}/button_ok`); state.hidden.delete(`${root}/button_no`); state.hidden.delete(`${root}/button_yes`);
      state.text.set(`${root}/button_no/txt`, 'CANCEL'); state.text.set(`${root}/button_yes/txt`, 'YES');
      state.actions.set(`${root}/button_no`, 'mapmaker:cancel-notice'); state.actions.set(`${root}/button_yes`, notice.action ?? 'mapmaker:cancel-notice');
    }
    const { width, height } = viewport();
    this.host.querySelector('.mapmaker-root')?.insertAdjacentHTML('beforeend', `<div class="mapmaker-dialog" data-mapmaker-notice role="dialog" aria-modal="true" aria-label="${escape(notice.title)}">${native.renderViewport(width, height, [{ name: root, x: width / 2, y: height / 2 }], state)}</div>`);
    const buttons = [...this.host.querySelectorAll<HTMLElement>('[data-mapmaker-notice] [data-action]')];
    const preferred = buttons.find(node => node.dataset.action === preferredAction && (!preferredPath || node.dataset.nativePath === preferredPath));
    const fallback = buttons.find(node => node.dataset.nativePath === `${root}/${notice.confirm ? 'button_no' : 'button_ok'}`) ?? buttons.find(node => node.dataset.action === 'mapmaker:cancel-notice');
    (preferred ?? fallback ?? buttons[0])?.focus({ preventScroll: true });
  }

  private renderAlert() { this.host.querySelector('.mapmaker-root')?.insertAdjacentHTML('beforeend', `<div class="mapmaker-alert" role="status">${escape(this.alert)}</div>`); }
}
