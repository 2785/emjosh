import { homedir } from 'node:os';
import { join } from 'node:path';
import type { Controller } from '@emdash/wire/rpc';
import { app, safeStorage } from 'electron';
import { setPeerProjectsProvider } from '@core/features/peers/api/node/peer-projects';
import { appDbPokes } from '@core/services/app-db/node/pokes';
import { log } from '@main/lib/logger';
import { createPeerOwnership, federate } from '@main/peers/federation/federated-controller';
import { PeerSources } from '@main/peers/federation/peer-sources';
import { PeerHostsStore, type TokenVault } from '@main/peers/peer-hosts-store';
import { PeerService } from '@main/peers/peer-service';

/** Seals tokens with the OS keychain; without one they are kept as plain text in a 0600 file. */
const vault: TokenVault = {
  encrypt: (plain) =>
    safeStorage.isEncryptionAvailable()
      ? `enc:${safeStorage.encryptString(plain).toString('base64')}`
      : `raw:${plain}`,
  decrypt: (sealed) =>
    sealed.startsWith('enc:')
      ? safeStorage.decryptString(Buffer.from(sealed.slice(4), 'base64'))
      : sealed.replace(/^raw:/, ''),
};

const ownership = createPeerOwnership();
const peerSources = new PeerSources(ownership, log);
let store: PeerHostsStore | undefined;
let service: PeerService | undefined;

export function getPeerHostsStore(): PeerHostsStore {
  store ??= new PeerHostsStore(join(app.getPath('userData'), 'peers.json'), vault);
  return store;
}

/** The process-wide service for the user's other computers; state lives in `<userData>/peers.json`. */
export function getPeerService(): PeerService {
  service ??= new PeerService({
    store: getPeerHostsStore(),
    inbox: join(homedir(), 'Emjosh Transfers'),
    syncSources: (hosts) => peerSources.refresh(hosts),
  });
  return service;
}

/**
 * The desktop wire extended over the paired computers: requests for their projects, tasks and
 * chats go to them. Also feeds their projects into this app's project list.
 */
export function federateDesktopWire(local: Controller): Controller {
  setPeerProjectsProvider(() => peerSources.projects());
  peerSources.onProjectsChanged(() => appDbPokes.projects.poke({}));
  return federate(local, () => peerSources.list(), ownership, log);
}
