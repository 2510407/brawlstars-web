export const BUFFIES_NOTIFICATION_PHASE = { view: 4, remove: 8, viewType: 528, removeType: 514, expectedType: 0, noNotification: -1 } as const;
export interface BuffiesNotificationState { identifier: number; viewed: boolean; removed: boolean }
export interface BuffiesNotificationAction { type: 528 | 514; notificationId: number; expectedType: 0 }
const int32 = (value: number) => Number.isInteger(value) && value >= -0x80000000 && value <= 0x7fffffff;
export function clawNotificationActions(state: BuffiesNotificationState, phase: number): BuffiesNotificationAction[] {
  if (!int32(phase) || !int32(state.identifier) || typeof state.viewed !== 'boolean' || typeof state.removed !== 'boolean') throw new Error('Invalid claw notification phase snapshot');
  const actions: BuffiesNotificationAction[] = [], source = BUFFIES_NOTIFICATION_PHASE;
  if (state.identifier === source.noNotification) return actions;
  if (phase >= source.view && !state.viewed) actions.push({ type: source.viewType, notificationId: state.identifier, expectedType: source.expectedType });
  if (phase >= source.remove && !state.removed) actions.push({ type: source.removeType, notificationId: state.identifier, expectedType: source.expectedType });
  return actions;
}

export class ClawNotificationLifecycle {
  private readonly state: BuffiesNotificationState;
  private pending: Promise<void> = Promise.resolve();
  constructor(state: BuffiesNotificationState) { clawNotificationActions(state, 0); this.state = { ...state }; }
  enter(phase: number, persist: (action: BuffiesNotificationAction) => Promise<void>) {
    const commit = this.pending.then(async () => {
      for (const action of clawNotificationActions(this.state, phase)) {
        await persist({ ...action });
        if (action.type === BUFFIES_NOTIFICATION_PHASE.viewType) this.state.viewed = true;
        else this.state.removed = true;
      }
    });
    this.pending = commit.catch(() => {}); return commit;
  }
  needs(phase: number) { return clawNotificationActions(this.state, phase).length > 0; }
}
