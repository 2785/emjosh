import {
  existsSync,
  readdirSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  downloadFromPeer,
  normalizePeerUrl,
  pairWithPeer,
  peerWorkspaces,
  sendToPeerWorkspace,
  tokenFromSetCookie,
  uploadToPeer,
} from '../peers/peer-client';
import { PeerHostsStore } from '../peers/peer-hosts-store';
import { PeerService } from '../peers/peer-service';
import { createTransferPolicy } from './peer-files';
import {
  startRemoteControlServer,
  type PeerApi,
  type RemoteControlServer,
} from './remote-control-server';
import { RemoteControlStore } from './remote-control-store';

describe('peer api', () => {
  let dir: string;
  let home: string;
  let store: RemoteControlStore;
  let server: RemoteControlServer;
  let base: string;
  let token: string;
  const sendMessage = vi.fn<PeerApi['sendMessage']>();

  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), 'peer-api-'));
    dir = realpathSync(dir);
    home = join(dir, 'home');
    mkdirSync(join(home, '.ssh'), { recursive: true });
    writeFileSync(join(home, '.ssh', 'id_ed25519'), 'private');
    writeFileSync(join(home, 'notes.txt'), 'hello');
    writeFileSync(join(dir, 'outside.txt'), 'outside');
    mkdirSync(join(dir, 'renderer'));
    writeFileSync(join(dir, 'renderer', 'index.html'), '<html><head></head></html>');
    writeFileSync(join(dir, 'icon.png'), 'png');
    store = new RemoteControlStore(join(dir, 'remote-control.json'));
    sendMessage.mockReset().mockResolvedValue({ workspaceId: 'w1', conversationId: 'c1' });
    const port = 20_000 + Math.floor(Math.random() * 20_000);
    server = await startRemoteControlServer({
      port,
      rendererRoot: join(dir, 'renderer'),
      iconFile: join(dir, 'icon.png'),
      productName: 'Emjosh',
      store,
      serveWire: () => () => {},
      peer: {
        computerName: async () => 'Studio',
        version: '1.2.3',
        transfers: createTransferPolicy({ home, tmp: join(dir, 'tmp') }),
        listWorkspaces: async () => [
          {
            id: 'w1',
            name: 'Fix login',
            projectId: 'p1',
            projectName: 'app',
            branch: 'fix-login',
            agentStatus: 'working',
            lastActivityAt: null,
            archived: false,
          },
        ],
        sendMessage,
      },
    });
    base = `http://127.0.0.1:${port}`;
    const { code } = store.createPairingCode();
    const paired = await store.pair(code, 'Laptop');
    token = paired!.token;
  });

  afterEach(async () => {
    await server.close();
    rmSync(dir, { recursive: true, force: true });
  });

  const target = () => ({ url: base, token });

  it('answers only to the bearer token, never to the device cookie', async () => {
    expect((await fetch(`${base}/api/peer/info`)).status).toBe(401);
    expect(
      (await fetch(`${base}/api/peer/info`, { headers: { Cookie: `emjosh_device=${token}` } }))
        .status
    ).toBe(401);
    const ok = await fetch(`${base}/api/peer/info`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(await ok.json()).toEqual({ computer: 'Studio', version: '1.2.3' });
  });

  it('lists workspaces and delivers messages with their sender', async () => {
    expect(await peerWorkspaces(target())).toMatchObject([{ id: 'w1', projectId: 'p1' }]);
    await sendToPeerWorkspace(target(), {
      workspaceId: 'w1',
      message: 'hi',
      placement: 'queue',
      from: { computer: 'Laptop', workspace: 'Docs' },
    });
    expect(sendMessage).toHaveBeenCalledWith({
      workspaceId: 'w1',
      message: 'hi',
      conversationId: undefined,
      placement: 'queue',
      from: { computer: 'Laptop', workspace: 'Docs' },
    });
    await expect(
      sendToPeerWorkspace(target(), {
        workspaceId: 'w1',
        message: '  ',
        from: { computer: 'Laptop' },
      })
    ).rejects.toThrow('Invalid message');
  });

  it('copies files into the inbox, to a path, and back out', async () => {
    const local = join(dir, 'report.pdf');
    writeFileSync(local, 'pdf bytes');
    const inbox = await uploadToPeer(target(), { localPath: local });
    expect(inbox.path).toBe(join(home, 'Emjosh Transfers', 'report.pdf'));
    expect(readFileSync(inbox.path, 'utf8')).toBe('pdf bytes');
    await expect(uploadToPeer(target(), { localPath: local })).rejects.toThrow('already exists');
    writeFileSync(local, 'v2');
    await uploadToPeer(target(), { localPath: local, overwrite: true });
    expect(readFileSync(inbox.path, 'utf8')).toBe('v2');

    const placed = await uploadToPeer(target(), {
      localPath: local,
      remotePath: join(home, 'deep', 'dir', 'x.bin'),
    });
    expect(readFileSync(placed.path, 'utf8')).toBe('v2');

    const fetched = await downloadFromPeer(target(), {
      remotePath: join(home, 'notes.txt'),
      inbox: join(dir, 'local-inbox'),
    });
    expect(fetched.path).toBe(join(dir, 'local-inbox', 'notes.txt'));
    expect(readFileSync(fetched.path, 'utf8')).toBe('hello');
    await expect(
      downloadFromPeer(target(), {
        remotePath: join(home, 'notes.txt'),
        inbox: join(dir, 'local-inbox'),
      })
    ).rejects.toThrow('already exists');
    expect(readdirOrEmpty(join(dir, 'local-inbox'))).toEqual(['notes.txt']);
  });

  it('refuses credential folders, other folders, relative paths and symlink escapes', async () => {
    const get = (path: string) =>
      downloadFromPeer(target(), { remotePath: path, inbox: join(dir, 'in') }).then(
        () => 'ok',
        (error: Error) => error.message
      );
    expect(await get(join(home, '.ssh', 'id_ed25519'))).toMatch(/not available/);
    expect(await get(join(dir, 'outside.txt'))).toMatch(/not available/);
    expect(await get('notes.txt')).toMatch(/absolute/);
    symlinkSync(join(dir, 'outside.txt'), join(home, 'link.txt'));
    expect(await get(join(home, 'link.txt'))).toMatch(/not available/);
    symlinkSync(join(home, '.ssh'), join(home, 'ssh-link'));
    expect(await get(join(home, 'ssh-link', 'id_ed25519'))).toMatch(/not available/);
    expect(await get(join(home, 'missing.txt'))).toMatch(/No such file/);
    const local = join(dir, 'x.txt');
    writeFileSync(local, 'x');
    await expect(
      uploadToPeer(target(), {
        localPath: local,
        remotePath: join(home, '.ssh', 'authorized_keys'),
      })
    ).rejects.toThrow(/not available/);
    expect(existsSync(join(home, '.ssh', 'authorized_keys'))).toBe(false);
  });

  it('prepares a webview onto a workspace of the computer', async () => {
    const hosts = new PeerHostsStore(join(dir, 'peers.json'), {
      encrypt: (plain) => plain,
      decrypt: (sealed) => sealed,
    });
    const host = await hosts.add({ name: 'Studio', url: base, token });
    const service = new PeerService({
      store: hosts,
      inbox: join(dir, 'inbox'),
      prepareEmbed: async (prepared) => `persist:peer-${prepared.id}`,
    });
    const embed = await service.embed('Studio', 'w1');
    expect(embed.partition).toBe(`persist:peer-${host.id}`);
    expect(embed.workspaceName).toBe('Fix login');
    const url = new URL(embed.url);
    expect(url.origin).toBe(base);
    expect(url.searchParams.get('embedded')).toBe('1');
    expect(JSON.parse(url.searchParams.get('open')!)).toEqual({
      type: 'emjosh-open',
      target: { kind: 'task', projectId: 'p1', taskId: 'w1' },
    });
    expect((await service.embed(host.id)).url).toBe(`${base}/?embedded=1`);
  });

  it('pairs with a code and reads the computer name', async () => {
    const { code } = store.createPairingCode();
    const result = await pairWithPeer({ url: base, code, deviceName: 'Laptop' });
    expect(result.computer).toBe('Studio');
    expect((await peerWorkspaces({ url: base, token: result.token })).length).toBe(1);
    await expect(pairWithPeer({ url: base, code: '000000', deviceName: 'x' })).rejects.toThrow(
      /did not work/
    );
  });
});

function readdirOrEmpty(path: string): string[] {
  try {
    return readdirSync(path);
  } catch {
    return [];
  }
}

describe('peer urls and cookies', () => {
  it('normalizes addresses to an origin', () => {
    expect(normalizePeerUrl('mac.tail.ts.net:8443')).toBe('https://mac.tail.ts.net:8443');
    expect(normalizePeerUrl(' https://mac.tail.ts.net:8443/pair ')).toBe(
      'https://mac.tail.ts.net:8443'
    );
  });

  it('reads the device token from set-cookie headers', () => {
    expect(
      tokenFromSetCookie(['other=1; Path=/', 'emjosh_device=abc123; Path=/; HttpOnly; Secure'])
    ).toBe('abc123');
    expect(tokenFromSetCookie(['other=1'])).toBeNull();
  });
});
