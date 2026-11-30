type Point = Readonly<{ x: number; y: number }>;
type Cell = Point | null;
const f = Math.fround;

export function nativeEditorPanThreshold(origin: Point, current: Point, scale: number): boolean {
  if (![origin.x, origin.y, current.x, current.y, scale].every(Number.isFinite) || scale <= 0) throw new RangeError('Invalid editor pointer snapshot');
  return [f(Math.abs(f(f(current.x) - f(origin.x))) * f(scale)), f(Math.abs(f(f(current.y) - f(origin.y))) * f(scale))].some(delta => delta > 10);
}

export function nativeEditorHoldWindow(elapsedSeconds: number): boolean {
  if (!Number.isFinite(elapsedSeconds) || elapsedSeconds < 0) throw new RangeError('Invalid editor hold time');
  const elapsed = f(elapsedSeconds);
  return elapsed > f(0.2) && elapsed <= 2;
}

type MoveAction = { kind: 'none' } | { kind: 'pan'; dx: number; dy: number } | { kind: 'trace'; point: Point } | { kind: 'object'; point: Point };
export class MapMakerGesture {
  mode: 0 | 1 | 2 | 3 = 0;
  active = false;
  private origin: Point = { x: 0, y: 0 };
  private current: Point = this.origin;
  private initialCell: Cell = null;
  private currentCell: Cell = null;
  private changedCell = false;
  private scale = 1;
  get point() { return this.current; }
  begin(point: Point, cell: Cell, scale: number) {
    nativeEditorPanThreshold(point, point, scale);
    this.active = true; this.mode = 0; this.origin = { ...point }; this.current = { ...point };
    this.initialCell = cell && { ...cell }; this.currentCell = this.initialCell; this.changedCell = false; this.scale = scale;
  }
  move(point: Point, cell: Cell): MoveAction {
    if (!this.active) return { kind: 'none' };
    const previous = this.current, wasPending = this.mode === 0; this.current = { ...point }; this.currentCell = cell;
    if (this.mode === 3) return { kind: 'trace', point: this.current };
    if (this.mode === 2) return { kind: 'object', point: this.current };
    if (this.mode === 0) {
      const logical = (p: Point) => ({ x: f(p.x / this.scale), y: f(p.y / this.scale) });
      if (nativeEditorPanThreshold(logical(this.origin), logical(point), this.scale)) this.mode = 1;
      else {
        if (cell?.x !== this.initialCell?.x || cell?.y !== this.initialCell?.y) this.changedCell = true;
        return { kind: 'none' };
      }
    }
    const from = wasPending ? this.origin : previous;
    return { kind: 'pan', dx: point.x - from.x, dy: point.y - from.y };
  }
  hold(elapsedSeconds: number, allowed: boolean, isOpen: boolean): MoveAction {
    if (!this.canHold(elapsedSeconds) || !allowed || !isOpen) return { kind: 'none' };
    this.mode = 3; return { kind: 'trace', point: this.current };
  }
  canHold(elapsedSeconds: number) {
    return this.active && this.mode === 0 && !this.changedCell && !!this.currentCell && this.currentCell.x !== -1 && this.currentCell.y !== -1 && nativeEditorHoldWindow(elapsedSeconds);
  }
  holdObject(elapsedSeconds: number, available: boolean): MoveAction {
    if (!available || !this.canHold(elapsedSeconds)) return { kind: 'none' };
    this.mode = 2; return { kind: 'object', point: this.current };
  }
  end(cancelled = false, point: Point = this.current): { kind: 'none' } | { kind: 'tap' | 'drop'; point: Point } {
    const tap = this.active && this.mode === 0 && !cancelled;
    const drop = this.active && this.mode === 2 && !cancelled;
    this.active = false;
    return tap ? { kind: 'tap', point } : drop ? { kind: 'drop', point } : { kind: 'none' };
  }
}
