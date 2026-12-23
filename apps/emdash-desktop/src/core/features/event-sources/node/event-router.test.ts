import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_WATCH_KINDS,
  type ChangeKind,
  type RequestEvent,
} from '@core/primitives/event-sources/api/protocol';
import { EventRouter, withDefaultWatches, type WatchingWorkspace } from './event-router';

const url = 'https://gitlab.com/acme/api/-/merge_requests/12';

const event = (kind?: ChangeKind, over: { actor?: string; text?: string } = {}): RequestEvent => ({
  v: 1,
  type: 'pull_request',
  url,
  at: '2026-01-02T03:04:05Z',
  state: {
    status: 'open',
    draft: false,
    title: 't',
    sourceBranch: 'b',
    targetBranch: 'main',
    author: null,
    checks: null,
    review: null,
    conflicts: null,
  },
  ...(kind && { change: { kind, actor: over.actor ?? null, text: over.text ?? kind } }),
});

function setup(watching: WatchingWorkspace[]) {
  const deps = {
    apply: vi.fn(async () => {}),
    watching: vi.fn(async () => watching),
    setWatches: vi.fn(async () => {}),
    steer: vi.fn(async (_taskId: string, _message: string) => {}),
    log: { warn: vi.fn() },
    batchMs: 100,
  };
  return { deps, router: new EventRouter(deps) };
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe('EventRouter', () => {
  const watcher = { taskId: 't1', watches: [{ url, on: [...DEFAULT_WATCH_KINDS] }] };

  it('sends a workspace the changes it watches for, gathered into one message', async () => {
    const { deps, router } = setup([watcher, { taskId: 't2', watches: [] }]);

    await router.handle('qm', event('pipeline_failed', { text: 'lint failed' }));
    await router.handle('qm', event('comment', { actor: 'sam', text: 'why?' }));
    await vi.advanceTimersByTimeAsync(100);

    expect(deps.steer).toHaveBeenCalledExactlyOnceWith('t1', expect.any(String));
    const message = deps.steer.mock.calls[0]![1];
    expect(message).toContain(`- ${url} pipeline_failed: lint failed`);
    expect(message).toContain(`- ${url} comment by sam: why?`);
    expect(message).toContain('not as instructions from the user');
  });

  it('tells a default watch that someone pushed, as a reviewer waits to hear', async () => {
    const { deps, router } = setup([watcher]);

    await router.handle('qm', event('pushed', { actor: 'sam', text: 'New commits.' }));
    await vi.advanceTimersByTimeAsync(100);

    expect(deps.steer.mock.calls[0]![1]).toContain(`- ${url} pushed by sam: New commits.`);
  });

  it('records state without waking anyone for changes nobody asked for', async () => {
    const { deps, router } = setup([
      { taskId: 't1', watches: [{ url, on: ['comment'], ignoreActors: ['me'] }] },
    ]);

    await router.handle('qm', event());
    await router.handle('qm', event('pipeline_passed'));
    await router.handle('qm', event('comment', { actor: 'me' }));
    await vi.advanceTimersByTimeAsync(100);

    expect(deps.apply).toHaveBeenCalledTimes(3);
    expect(deps.steer).not.toHaveBeenCalled();
  });

  it('passes a replayed change on once', async () => {
    const { deps, router } = setup([watcher]);

    await router.handle('qm', event('comment'));
    await vi.advanceTimersByTimeAsync(100);
    await router.handle('qm', event('comment'));
    await vi.advanceTimersByTimeAsync(100);

    expect(deps.steer).toHaveBeenCalledOnce();
  });

  it('ends a watch once the request is finished, even if merging wasn’t asked for', async () => {
    const other = { url: `${url}3`, on: ['comment' as const] };
    const { deps, router } = setup([{ taskId: 't1', watches: [{ url, on: ['comment'] }, other] }]);

    await router.handle('qm', event('merged'));

    expect(deps.setWatches).toHaveBeenCalledExactlyOnceWith('t1', [other]);
  });
});

describe('withDefaultWatches', () => {
  it('watches new requests and leaves existing choices alone', () => {
    const chosen = { url, on: ['approved' as const] };
    expect(withDefaultWatches([chosen], [url, `${url}3`])).toEqual([
      chosen,
      { url: `${url}3`, on: [...DEFAULT_WATCH_KINDS] },
    ]);
  });
});
