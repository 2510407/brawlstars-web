import { validateLeaderboardRequest, validateLeaderboardSnapshot, type LeaderboardProvider, type LeaderboardRequest, type LeaderboardSnapshot } from './leaderboard-model';

export type LeaderboardAcquisitionState =
  | { readonly kind: 'unavailable'; readonly request: LeaderboardRequest | null }
  | { readonly kind: 'loading'; readonly request: LeaderboardRequest }
  | { readonly kind: 'ready'; readonly request: LeaderboardRequest; readonly snapshot: LeaderboardSnapshot }
  | { readonly kind: 'failed'; readonly request: LeaderboardRequest; readonly error: Error };

export class LeaderboardAcquisition {
  private generation = 0;
  private abort: AbortController | null = null;
  private disposed = false;
  state: LeaderboardAcquisitionState = Object.freeze({ kind: 'unavailable', request: null });

  constructor(private readonly provider: LeaderboardProvider | undefined, private readonly onState: (state: LeaderboardAcquisitionState) => void) {}

  async load(value: LeaderboardRequest) {
    if (this.disposed) return;
    const request = validateLeaderboardRequest(value), generation = ++this.generation;
    this.abort?.abort();
    const abort = new AbortController(); this.abort = abort;
    if (!this.provider) { this.publish({ kind: 'unavailable', request }); return; }
    this.publish({ kind: 'loading', request });
    if (this.disposed || generation !== this.generation) return;
    let next: LeaderboardAcquisitionState;
    try {
      const result = await this.provider(request, abort.signal);
      if (this.disposed || generation !== this.generation || abort.signal.aborted) return;
      if (result?.kind === 'unavailable') next = { kind: 'unavailable', request };
      else if (result?.kind === 'ready') next = { kind: 'ready', request, snapshot: validateLeaderboardSnapshot(result.snapshot, request) };
      else throw new Error('Leaderboard provider returned an unresolved result');
    } catch (error) {
      if (this.disposed || generation !== this.generation || abort.signal.aborted) return;
      const failure = new Error(error instanceof Error ? error.message : String(error));
      if (error instanceof Error) { failure.name = error.name; failure.stack = error.stack; }
      next = { kind: 'failed', request, error: Object.freeze(failure) };
    }
    this.publish(next);
  }

  cancel() {
    if (this.disposed) return;
    this.generation++; this.abort?.abort(); this.abort = null;
    this.publish({ kind: 'unavailable', request: null });
  }

  dispose() {
    this.disposed = true; this.generation++; this.abort?.abort(); this.abort = null;
  }

  private publish(state: LeaderboardAcquisitionState) {
    if (this.disposed) return;
    this.state = Object.freeze(state);
    this.onState(this.state);
  }
}
