import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PeerHostsStore, type TokenVault } from './peer-hosts-store';

const vault: TokenVault = {
  encrypt: (plain) => `sealed:${plain.split('').reverse().join('')}`,
  decrypt: (sealed) => sealed.slice(7).split('').reverse().join(''),
};

describe('peer hosts store', () => {
  let dir: string;
  let file: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'peer-hosts-'));
    file = join(dir, 'peers.json');
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('keeps tokens sealed on disk and out of listings', async () => {
    const store = new PeerHostsStore(file, vault);
    const host = await store.add({ name: 'Studio', url: 'https://studio:8443', token: 'secret' });
    expect(readFileSync(file, 'utf8')).not.toContain('"secret"');
    expect(await store.list()).toEqual([host]);
    expect(JSON.stringify(await store.list())).not.toContain('secret');
    expect(await new PeerHostsStore(file, vault).get(host.id)).toMatchObject({ token: 'secret' });
  });

  it('gives each host its own colour slot, reusing freed ones', async () => {
    const store = new PeerHostsStore(file, vault);
    const a = await store.add({ name: 'A', url: 'https://a', token: 't' });
    const b = await store.add({ name: 'B', url: 'https://b', token: 't' });
    expect([a.colorIndex, b.colorIndex]).toEqual([0, 1]);
    await store.remove(a.id);
    expect((await store.add({ name: 'C', url: 'https://c', token: 't' })).colorIndex).toBe(0);
  });

  it('remembers this computer’s name', async () => {
    const store = new PeerHostsStore(file, vault);
    await store.setComputerName(' Desk ');
    expect((await new PeerHostsStore(file, vault).load()).computerName).toBe('Desk');
    await store.setComputerName('');
    expect((await store.load()).computerName).toBeUndefined();
  });
});
