import type { Controller } from '@emdash/wire/rpc';
import { describe, expect, it } from 'vitest';
import { createPeerOwnership } from './federated-controller';
import { PeerSources } from './peer-sources';

describe('peer sources', () => {
  it('lists a computer’s projects on its host, and keeps the last list when it stops answering', async () => {
    const ownership = createPeerOwnership();
    const sources = new PeerSources(ownership);
    // Swap in a controller for the one paired computer.
    sources.refresh([
      {
        id: 'abc',
        name: 'Studio',
        url: 'https://studio.example:8443',
        colorIndex: 0,
        addedAt: 0,
        token: 't',
      },
    ]);
    const source = sources.list()[0]!;
    expect(source.host).toBe('peer-abc');

    let answering = true;
    const controller: Controller = {
      call: async () => undefined,
      resolveLive: () => ({
        snapshot: async () => {
          if (!answering) return new Promise(() => {});
          return {
            generation: 1,
            sequence: 1,
            timestamp: 1,
            data: {
              projects: [
                {
                  type: 'local',
                  id: '11111111-1111-4111-8111-111111111111',
                  name: 'emdash',
                  path: '/Users/studio/emdash',
                  baseRef: null,
                  repositoryWorkspaceId: null,
                  createdAt: 'a',
                  updatedAt: 'b',
                },
              ],
            },
          };
        },
        subscribe: async () => () => {},
      }),
      acquireLive: () => null,
    };
    (source as { controller: Controller }).controller = controller;

    const first = await sources.projects();
    expect(first).toMatchObject([{ type: 'ssh', connectionId: 'peer-abc', name: 'emdash' }]);
    expect(ownership.owned.get('11111111-1111-4111-8111-111111111111')).toBe('peer-abc');

    answering = false;
    expect(await sources.projects()).toEqual(first);
    sources.dispose();
  }, 10_000);
});
