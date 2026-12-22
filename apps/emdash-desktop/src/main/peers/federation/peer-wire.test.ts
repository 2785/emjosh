import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  blobSourceFromBytes,
  connect,
  markDownloadFileOpen,
  memoryTransportPair,
  serve,
  type Controller,
  type LiveSource,
} from '@emdash/wire/rpc';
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
const REFLECTED = '22222222-2222-4222-8222-222222222222';

describe('another computer over its real wire socket', () => {
  let dir: string;
  let server: RemoteControlServer;
  let sources: PeerSources;
  let base: string;
  let token: string;
  const peerCalls: Array<{ path: string; input: unknown }> = [];
  const uploaded: Array<{ name: string; bytes: Uint8Array }> = [];

  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), 'peer-wire-'));
    mkdirSync(join(dir, 'renderer'));
    writeFileSync(join(dir, 'renderer', 'index.html'), '<html><head></head></html>');
    writeFileSync(join(dir, 'icon.png'), 'png');
    const store = new RemoteControlStore(join(dir, 'remote-control.json'));
    const desktop: Controller = {
      call: async (path, input, meta) => {
        peerCalls.push({ path, input });
        if (path === 'files.upload' && meta?.uploadFile) {
          uploaded.push({ name: meta.uploadFile.name, bytes: await meta.uploadFile.bytes() });
          return { success: true, data: { stored: meta.uploadFile.name } };
        }
        if (path === 'files.download') {
          return {
            success: true,
            data: markDownloadFileOpen(
              { name: 'a.txt', mimeType: 'text/plain' },
              blobSourceFromBytes(new TextEncoder().encode('from the studio'))
            ),
          };
        }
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
                  // This computer's own project, reflected back by a computer paired with it.
                  {
                    type: 'ssh',
                    connectionId: 'peer-me',
                    id: REFLECTED,
                    name: 'mine',
                    path: '/Users/me/mine',
                    baseRef: null,
                    repositoryWorkspaceId: null,
                    createdAt: 'a',
                    updatedAt: 'b',
                  },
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
    uploaded.length = 0;
  });

  it('reads its own projects as projects on its host, not the ones it has from elsewhere', async () => {
    const projects = await sources.projects();
    expect(projects).toHaveLength(1);
    expect(projects).toMatchObject([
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

  it('passes an upload to the computer and a download back', async () => {
    const federated = federate(
      { call: async () => 'local', resolveLive: () => null, acquireLive: () => null },
      () => sources.list()
    );
    const { left, right } = memoryTransportPair();
    const stopServing = serve(left, federated);
    const connection = connect(right);
    const host = { type: 'remote', id: 'peer-abc' };

    const channel = 'upload-1';
    const producer = connection.openBlobProducer(
      channel,
      blobSourceFromBytes(new TextEncoder().encode('from the macbook'))
    );
    const stored = await connection.call(
      'files.upload',
      { host },
      { upload: { channel, meta: { name: 'note.txt', mimeType: 'text/plain', size: 16 } } }
    );
    producer.close();
    expect(stored).toEqual({ success: true, data: { stored: 'note.txt' } });
    expect(uploaded).toHaveLength(1);
    expect(new TextDecoder().decode(uploaded[0]!.bytes)).toBe('from the macbook');

    const opened = (await connection.call('files.download', { host })) as {
      success: true;
      data: { meta: { name: string }; channel: string };
    };
    expect(opened.data.meta.name).toBe('a.txt');
    const consumer = connection.openBlobConsumer(opened.data.channel);
    expect(new TextDecoder().decode(await consumer.bytes())).toBe('from the studio');

    connection.dispose();
    stopServing();
  });

  it('reads a download straight through the computer controller', async () => {
    const result = (await sources.list()[0]!.controller.call('files.download', {})) as {
      success: true;
      data: { source: AsyncIterable<Uint8Array> };
    };
    const parts: Uint8Array[] = [];
    for await (const chunk of result.data.source) parts.push(chunk);
    expect(new TextDecoder().decode(Buffer.concat(parts))).toBe('from the studio');
  });
});
