import type { EventSourceStatus } from '@core/primitives/event-sources/api/protocol';

export type EventSourcesHandle = {
  statuses(): EventSourceStatus[];
  /** Whether anything is reporting events right now. */
  delivering(): boolean;
  /** Re-reads what's watched at the next pass, e.g. after a workspace gains a watch. */
  watchesChanged(): void;
};

/** The running event sources, once workspace control has started them. */
let current: EventSourcesHandle | null = null;

export function setEventSources(handle: EventSourcesHandle | null): void {
  current = handle;
}

export function getEventSources(): EventSourcesHandle | null {
  return current;
}
