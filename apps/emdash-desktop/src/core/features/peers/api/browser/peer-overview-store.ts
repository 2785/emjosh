import { useSyncExternalStore } from 'react';
import { IS_PERSONAL } from '@core/primitives/app-identity/api/app-identity';
import type { PeerOverview } from '../index';
import { getPeersClient } from './client';

const POLL_MS = 15_000;

type Snapshot = {
  computerName: string | null;
  computers: PeerOverview[];
};

let snapshot: Snapshot = { computerName: null, computers: [] };
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | undefined;

async function refresh(): Promise<void> {
  try {
    const client = await getPeersClient();
    const [computerName, computers] = await Promise.all([client.computerName(), client.overview()]);
    snapshot = { computerName, computers };
    for (const listener of listeners) listener();
  } catch {
    // Keep the last answer; the next poll tries again.
  }
}

/** Reloads the paired computers now, e.g. after pairing or removing one. */
export function refreshPeerOverview(): Promise<void> {
  return refresh();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (listeners.size === 1) {
    void refresh();
    timer = setInterval(() => void refresh(), POLL_MS);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && timer) {
      clearInterval(timer);
      timer = undefined;
    }
  };
}

const none = () => () => {};

/** This computer's name and the paired computers with their workspaces, kept current. */
export function usePeerOverview(): Snapshot {
  return useSyncExternalStore(IS_PERSONAL ? subscribe : none, () => snapshot);
}
