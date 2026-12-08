import type { SessionNotification } from '@agentclientprotocol/sdk';
import { noopLogger } from '@emdash/shared/logger';
import { describe, expect, it, vi } from 'vitest';
import type { NormalizedEvent } from '#runtimes/acp/api';
import type { AcpConnectionContext } from '#runtimes/acp/node/connection/source';
import { SessionRouter, type SessionRouteTarget } from './session-router';

describe('SessionRouter', () => {
  it('drops unknown updates instead of retaining them for a later registration', () => {
    const target = targetSpy();
    const router = new SessionRouter(target, noopLogger);
    const connection = context(1);
    const owner = 'claude:/repo:1';

    router.onSessionUpdate(connection, notification('late', 'first'), event('first'));
    router.register(owner, 'late', 'conversation-a');

    expect(target.onSessionUpdate).not.toHaveBeenCalled();
  });

  it('routes only the requested session id during a load and reports others as strays', () => {
    const target = targetSpy();
    const router = new SessionRouter(target, noopLogger);
    const connection = context(1);
    const owner = 'claude:/repo:1';
    const endLoad = router.beginLoad(owner, 'requested', 'conversation-a');

    router.onSessionUpdate(connection, notification('requested', 'first'), event('first'));
    router.onSessionUpdate(connection, notification('other', 'first'), event('first'));

    expect(target.onSessionUpdate.mock.calls.map(([, , params]) => params.sessionId)).toEqual([
      'requested',
    ]);
    expect(router.strayLoadSessionIds(owner)).toEqual(['other']);

    endLoad();
    router.onSessionUpdate(connection, notification('unknown', 'after'), event('after'));
    expect(target.onSessionUpdate).toHaveBeenCalledTimes(1);
    expect(router.strayLoadSessionIds(owner)).toEqual([]);
  });

  it('delivers updates sent before a session/new answer to the new session only', () => {
    const target = targetSpy();
    const router = new SessionRouter(target, noopLogger);
    const connection = context(1);
    const owner = 'claude:/repo:1';
    router.register(owner, 'existing', 'conversation-a');
    const pending = router.beginNew(owner);

    router.onSessionUpdate(connection, notification('fresh', 'commands'), event('commands'));
    router.onSessionUpdate(connection, notification('stray', 'noise'), event('noise'));
    expect(target.onSessionUpdate).not.toHaveBeenCalled();

    pending.claim('fresh', 'conversation-b');

    expect(target.onSessionUpdate).toHaveBeenCalledTimes(1);
    expect(target.onSessionUpdate.mock.calls[0]?.[0]).toBe('conversation-b');
    router.onSessionUpdate(connection, notification('stray', 'later'), event('later'));
    expect(target.onSessionUpdate).toHaveBeenCalledTimes(1);
  });

  it('drops updates held for a session/new that ends without an answer', () => {
    const target = targetSpy();
    const router = new SessionRouter(target, noopLogger);
    const connection = context(1);
    const owner = 'claude:/repo:1';
    const pending = router.beginNew(owner);
    router.onSessionUpdate(connection, notification('lost', 'a'), event('a'));

    pending.end();
    router.register(owner, 'lost', 'conversation-a');

    expect(target.onSessionUpdate).not.toHaveBeenCalled();
  });

  it('rejects overlapping provisional loads for one process owner', () => {
    const router = new SessionRouter(targetSpy(), noopLogger);
    const owner = 'claude:/repo:1';
    const endLoad = router.beginLoad(owner, 'session-a', 'conversation-a');

    expect(() => router.beginLoad(owner, 'session-b', 'conversation-b')).toThrow(
      'ACP load already active'
    );

    endLoad();
    const endSecondLoad = router.beginLoad(owner, 'session-b', 'conversation-b');
    endSecondLoad();
  });

  it('drops routes and provisional loading state when a generation is invalidated', () => {
    const target = targetSpy();
    const router = new SessionRouter(target, noopLogger);
    const connection = context(1);
    const owner = 'claude:/repo:1';
    router.beginLoad(owner, 'loaded', 'conversation-a');

    router.invalidate(owner);
    router.onSessionUpdate(connection, notification('loaded', 'first'), event('first'));
    router.onSessionUpdate(connection, notification('rebound', 'second'), event('second'));

    expect(target.onSessionUpdate).not.toHaveBeenCalled();
    expect(router.hasRoutesFor('conversation-a')).toBe(false);
    expect(router.isLoadingConversation('conversation-a')).toBe(false);
  });
});

function targetSpy() {
  return {
    onSessionUpdate: vi.fn<SessionRouteTarget['onSessionUpdate']>(),
    onPermissionRequest: vi.fn<SessionRouteTarget['onPermissionRequest']>(),
    onCreateTerminal: vi.fn<SessionRouteTarget['onCreateTerminal']>(),
  };
}

function context(generation: number): AcpConnectionContext {
  return {
    key: 'claude:/repo',
    generation,
    providerId: 'claude',
    cwd: '/repo',
    env: {},
    normalize: vi.fn(),
  };
}

function notification(sessionId: string, sessionUpdate: string): SessionNotification {
  return {
    sessionId,
    update: { sessionUpdate } as SessionNotification['update'],
  };
}

function event(id: string): NormalizedEvent {
  return { type: 'unknown', raw: { id } } as unknown as NormalizedEvent;
}
