import { homedir } from 'node:os';
import { join } from 'node:path';
import { app, safeStorage } from 'electron';
import { PeerHostsStore, type TokenVault } from '@main/peers/peer-hosts-store';
import { PeerService } from '@main/peers/peer-service';
import { preparePeerEmbed } from './peer-embed';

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
    prepareEmbed: preparePeerEmbed,
  });
  return service;
}
