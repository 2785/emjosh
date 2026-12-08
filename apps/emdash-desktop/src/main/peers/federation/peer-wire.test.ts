import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { serve, type Controller, type LiveSource } from '@emdash/wire/rpc';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTransferPolicy } from '../../remote-control/peer-files';
import {
  startRemoteControlServer,
  type RemoteControlServer,
} from '../../remote-control/remote-control-server';
import { RemoteControlStore } from '../../remote-control/remote-control-store';
import { federate, createPeerOwnership } from './federated-controller';
import { PeerSources } from './peer-sources';

const PROJECT = '11111111-1111-4111-8111-111111111111';

describe('another computer over its real wire socket', () => {
  let dir: string;
  let server: RemoteControlServer;
  let sources: PeerSources;
  let base: string;
  let token: string;
  const peerCalls: Array<{ path: string; input: unknown }> = [];

  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), 'peer-wire-'));
    mkdirSync(join(dir, 'renderer'));
    writeFileSync(join(dir, 'renderer', 'index.html'), '<html><head></head></html>');
    writeFileSync(join(dir, 'icon.png'), 'png');
    const store = new RemoteControlStore(join(dir, 'remote-control.json'));
    const desktop: Controller = {
      call: async (path, input) => {
        peerCalls.push({ path, input });
        return { echoed: input };
      },
      resolveLive: (topic) => live(topic),
      acquireLive: (topic) => {
        const source = live(topic);
        return source ? { ready: async () => source, release: async () => {} } : null;
      },
    };
    function live(topic: string): LiveSource | null {
      return topic === 'projects.projectList.list'
        ? {
            snapshot: async () => ({
              generation: 1,
              sequence: 1,
              timestamp: 1,
              data: {
                projects: [
                  {
                    type: 'local',
                    id: PROJECT,
                    name: 'emdash',
                    path: '/Users/studio/emdash',
                    baseRef: null,
                    repositoryWorkspaceId: null,
                    createdAt: 'a',
                    updatedAt: 'b',
                  },
                ],
              },
            }),
            subscribe: async () => () => {},
          }
        : null;
    }
    const port = 20_000 + Math.floor(Math.random() * 20_000);
    server = await startRemoteControlServer({
      port,
      rendererRoot: join(dir, 'renderer'),
      iconFile: join(dir, 'icon.png'),
      productName: 'Emjosh',
      store,
      serveWire: (transport) => serve(transport, desktop),
      peer: {
        computerName: async () => 'Studio',
        version: '1',
        transfers: createTransferPolicy({ home: dir, tmp: dir }),
        listWorkspaces: async () => [],
        sendMessage: async () => ({ workspaceId: '', conversationId: '' }),
      },
    });
    base = `http://127.0.0.1:${port}`;
    const { code } = store.createPairingCode();
    token = (await store.pair(code, 'Laptop'))!.token;
    sources = new PeerSources(createPeerOwnership());
    sources.refresh([{ id: 'abc', name: 'Studio', url: base, colorIndex: 0, addedAt: 0, token }]);
  });

  afterEach(async () => {
    sources.dispose();
    await server.close();
    rmSync(dir, { recursive: true, force: true });
    peerCalls.length = 0;
  });

  it('reads its projects as projects on its host', async () => {
    expect(await sources.projects()).toMatchObject([
      { type: 'ssh', connectionId: 'peer-abc', id: PROJECT, path: '/Users/studio/emdash' },
    ]);
  });

  it('answers calls for what it owns, as local there', async () => {
    await sources.projects();
    const ownership = createPeerOwnership();
    const federated = federate(
      { call: async () => 'local', resolveLive: () => null, acquireLive: () => null },
      () => sources.list(),
      ownership
    );
    ownership.learn('peer-abc', { id: PROJECT });
    const result = await federated.call('tasks.getDeletePreflight', {
      projectId: PROJECT,
      host: { type: 'remote', id: 'peer-abc' },
    });
    expect(peerCalls).toEqual([
      {
        path: 'tasks.getDeletePreflight',
        input: { projectId: PROJECT, host: { type: 'local', id: 'local' } },
      },
    ]);
    expect(result).toEqual({
      echoed: { projectId: PROJECT, host: { type: 'remote', id: 'peer-abc' } },
    });
  });
});
