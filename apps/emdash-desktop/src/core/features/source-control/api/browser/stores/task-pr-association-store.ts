import type { PullRequest } from '@emdash/plugins/pull-requests/schemas';
import { isDeepEqual } from '@emdash/shared';
import { systemClock, type Clock } from '@emdash/shared/scheduling';
import { makeAutoObservable, observable } from 'mobx';
import type { PrCheckoutDrift } from '@core/services/pull-requests/api';

export type TaskPrAssociationState =
  | { readonly kind: 'unknown' }
  | { readonly kind: 'none'; readonly observedAt: number }
  | {
      readonly kind: 'associated';
      readonly pullRequests: readonly PullRequest[];
      readonly observedAt: number;
    };

/** Task-lifetime ownership boundary for renderer-derived PR association state. */
export class TaskPrAssociationStore {
  private _state: TaskPrAssociationState = { kind: 'unknown' };
  private _checkoutDrift: PrCheckoutDrift = { kind: 'unknown' };
  private _linked: readonly PullRequest[] = [];

  constructor(private readonly clock: Clock = systemClock) {
    makeAutoObservable<TaskPrAssociationStore, '_state' | '_checkoutDrift' | '_linked' | 'clock'>(
      this,
      {
        _state: observable.ref,
        _checkoutDrift: observable.ref,
        _linked: observable.ref,
        clock: false,
      }
    );
  }

  get state(): TaskPrAssociationState {
    return this._state;
  }

  get pullRequests(): readonly PullRequest[] {
    return this._state.kind === 'associated' ? this._state.pullRequests : [];
  }

  /** The checkout's MRs plus the ones the task's agent opened elsewhere. */
  get allPullRequests(): readonly PullRequest[] {
    const own = this.pullRequests;
    const urls = new Set(own.map((pr) => pr.url));
    return [...own, ...this._linked.filter((pr) => !urls.has(pr.url))];
  }

  setLinked(pullRequests: readonly PullRequest[]): void {
    if (!isDeepEqual(this._linked, pullRequests)) this._linked = [...pullRequests];
  }

  get checkoutDrift(): PrCheckoutDrift {
    return this._checkoutDrift;
  }

  /** Keeps the current state when nothing changed, so observers don't re-render. */
  setAssociation(pullRequests: readonly PullRequest[], checkoutDrift: PrCheckoutDrift): void {
    if (
      this._state.kind !== 'unknown' &&
      isDeepEqual(this.pullRequests, pullRequests) &&
      isDeepEqual(this._checkoutDrift, checkoutDrift)
    ) {
      return;
    }
    const observedAt = this.clock.now();
    this._state =
      pullRequests.length > 0
        ? { kind: 'associated', pullRequests: [...pullRequests], observedAt }
        : { kind: 'none', observedAt };
    this._checkoutDrift = checkoutDrift;
  }

  updateAssociatedPr(pullRequest: PullRequest): void {
    if (this._state.kind !== 'associated') return;
    const index = this._state.pullRequests.findIndex(
      (candidate) => candidate.url === pullRequest.url
    );
    if (index < 0) return;
    const pullRequests = [...this._state.pullRequests];
    pullRequests[index] = pullRequest;
    this._state = { kind: 'associated', pullRequests, observedAt: this.clock.now() };
  }
}
