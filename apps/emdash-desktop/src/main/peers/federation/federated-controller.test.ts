import type { Controller, LiveSource, LiveUpdate } from '@emdash/wire/rpc';
import { describe, expect, it, vi } from 'vitest';
import { federate, type PeerSource } from './federated-controller';
import { fromPeer, toPeer } from './rewrite';

const HOST = 'peer-abc123';
const PROJECT = '11111111-1111-4111-8111-111111111111';
const TASK = '22222222-2222-4222-8222-222222222222';

const peerProject = {
  type: 'local',
  id: PROJECT,
  name: 'emdash',
  path: '/Users/studio/emdash',
  baseRef: 'main',
  repositoryWorkspaceId: null,
  createdAt: 'a',
  updatedAt: 'b',
};

function fakeController(
  calls: Array<{ path: string; input: unknown }>,
  answers: Record<string, unknown>
) {
  const sources = new Map<string, LiveSource>();
  const controller: Controller = {
    call: async (path, input) => {
      calls.push({ path, input });
      return answers[path];
    },
    resolveLive: (topic) => sources.get(topic) ?? null,
    acquireLive: () => null,
  };
  return { controller, sources };
}

describe('rewriting between a peer and this app', () => {
  it('moves the peer’s local things onto its host and back', () => {
    const seen = fromPeer(
      {
        host: { type: 'local', id: 'local' },
        serialized: 'local:local',
        uri: 'emdash-file://v2/local/local/root/Users/studio/a.ts',
        project: peerProject,
        task: { activeWorkspace: { workspaceId: 'w', path: '/Users/studio/wt' } },
        params: { type: 'local' },
      },
      HOST
    ) as Record<string, unknown>;
    expect(seen['host']).toEqual({ type: 'remote', id: HOST });
    expect(seen['serialized']).toBe(`remote:${HOST}`);
    expect(seen['uri']).toBe(`emdash-file://v2/remote/${HOST}/root/Users/studio/a.ts`);
    expect(seen['project']).toMatchObject({
      type: 'ssh',
      connectionId: HOST,
      path: '/Users/studio/emdash',
    });
    expect(seen['task']).toEqual({});
    expect(seen['params']).toEqual({ type: 'ssh', connectionId: HOST });

    const original = {
      host: { type: 'local', id: 'local' },
      serialized: 'local:local',
      uri: 'emdash-file://v2/local/local/root/Users/studio/a.ts',
      project: peerProject,
      params: { type: 'local' },
    };
    expect(toPeer(seen, HOST)).toEqual({ ...original, task: {} });
  });

  it('leaves this computer’s own local things alone', () => {
    const own = { host: { type: 'local', id: 'local' }, uri: 'emdash-file://v2/local/local/x' };
    expect(toPeer(own, HOST)).toEqual(own);
  });
});

describe('federated controller', () => {
  function setup() {
    const localCalls: Array<{ path: string; input: unknown }> = [];
    const peerCalls: Array<{ path: string; input: unknown }> = [];
    const local = fakeController(localCalls, { 'tasks.deleteTask': 'local-result' });
    const peer = fakeController(peerCalls, {
      'tasks.createTask': { success: true, data: { id: TASK, projectId: PROJECT } },
      'files.fs.exists': true,
    });
    const sources: PeerSource[] = [{ host: HOST, controller: peer.controller }];
    return {
      federated: federate(local.controller, () => sources),
      localCalls,
      peerCalls,
      local,
      peer,
    };
  }

  it('sends calls naming the peer’s host to the peer, as local there', async () => {
    const { federated, peerCalls, localCalls } = setup();
    await federated.call('files.fs.exists', {
      uri: `emdash-file://v2/remote/${HOST}/root/Users/studio/a.ts`,
    });
    expect(localCalls).toEqual([]);
    expect(peerCalls).toEqual([
      {
        path: 'files.fs.exists',
        input: { uri: 'emdash-file://v2/local/local/root/Users/studio/a.ts' },
      },
    ]);
  });

  it('sends calls about ids the peer reported to the peer, and others here', async () => {
    const { federated, peerCalls, localCalls } = setup();
    await federated.call('files.fs.exists', { uri: `emdash-file://v2/remote/${HOST}/root/x` });
    await federated.call('tasks.createTask', { uri: `emdash-file://v2/remote/${HOST}/root/x` });
    // The peer's answer named a task; calls about it now go there.
    await federated.call('tasks.deleteTask', { taskId: TASK });
    expect(peerCalls.at(-1)).toEqual({ path: 'tasks.deleteTask', input: { taskId: TASK } });
    await federated.call('tasks.deleteTask', { taskId: '33333333-3333-4333-8333-333333333333' });
    expect(localCalls).toEqual([
      { path: 'tasks.deleteTask', input: { taskId: '33333333-3333-4333-8333-333333333333' } },
    ]);
  });

  it('serves a peer’s live model with its data rewritten and its key translated', async () => {
    const localCalls: Array<{ path: string; input: unknown }> = [];
    const local = fakeController(localCalls, {});
    const topics: string[] = [];
    let push: ((update: LiveUpdate) => void) | undefined;
    const peer: Controller = {
      call: async () => undefined,
      resolveLive: (topic) => {
        topics.push(topic);
        return {
          snapshot: async () => ({
            generation: 1,
            sequence: 1,
            timestamp: 1,
            data: { tasks: [{ activeWorkspace: { workspaceId: 'w', path: '/p' } }] },
          }),
          subscribe: async (cb) => {
            push = cb;
            return () => {};
          },
        };
      },
      acquireLive: () => null,
    };
    const federated = federate(local.controller, () => [{ host: HOST, controller: peer }]);
    const topic = `hosts.availability.state|${JSON.stringify({ host: { id: HOST, type: 'remote' } })}`;
    const live = federated.resolveLive(topic)!;
    const snapshot = await live.snapshot();
    expect(topics).toEqual(['hosts.availability.state|{"host":{"id":"local","type":"local"}}']);
    // The peer's open workspace for a task is not passed on: it would make this window open it.
    expect(snapshot.data).toEqual({ tasks: [{}] });

    const updates: LiveUpdate[] = [];
    await live.subscribe((update) => updates.push(update));
    push?.({
      generation: 1,
      baseSequence: 1,
      sequence: 2,
      timestamp: 2,
      delta: [
        { op: 'replace', path: ['x'], value: 'local:local' },
        {
          op: 'add',
          path: ['tasks', 0, 'activeWorkspace'],
          value: { workspaceId: 'w', path: '/p' },
        },
        { op: 'remove', path: ['tasks', 0, 'activeWorkspace', 'path'] },
      ],
    });
    expect(updates[0]?.delta).toEqual([{ op: 'replace', path: ['x'], value: `remote:${HOST}` }]);
  });

  it('uses this computer’s controller when no computer is paired', async () => {
    const calls: Array<{ path: string; input: unknown }> = [];
    const local = fakeController(calls, { 'tasks.deleteTask': 'ok' });
    const federated = federate(local.controller, () => []);
    expect(await federated.call('tasks.deleteTask', { taskId: TASK })).toBe('ok');
    const spy = vi.spyOn(local.controller, 'resolveLive');
    federated.resolveLive('x');
    expect(spy).toHaveBeenCalledWith('x');
  });
});
