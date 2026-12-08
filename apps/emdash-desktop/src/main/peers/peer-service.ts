import { hostname } from 'node:os';
import type {
  PeerComputer,
  PeerOverview,
  PeerWorkspaceSummary,
} from '@core/features/peers/api/contract';
import { peerColor } from '@core/features/peers/api/contract';
import type { PeersOperations } from '@core/features/peers/node/wire-controller';
import {
  downloadFromPeer,
  normalizePeerUrl,
  pairWithPeer,
  peerWorkspaces,
  sendToPeerWorkspace,
  uploadToPeer,
} from './peer-client';
import type { PeerHost, PeerHostsStore } from './peer-hosts-store';

export type PeerServiceDeps = {
  store: PeerHostsStore;
  /** Brings the wire connections to the paired computers in line with the store. */
  syncSources?(hosts: (PeerHost & { token: string })[]): void;
  /** Where files fetched from other computers land by default. */
  inbox: string;
};

const asComputer = (host: PeerHost): PeerComputer => ({
  id: host.id,
  name: host.name,
  url: host.url,
  color: peerColor(host.colorIndex),
});

/**
 * The user's other computers running this app: pairing with them, seeing their workspaces,
 * opening them, and what agents here can do there (message a workspace, copy files).
 */
export class PeerService implements PeersOperations {
  constructor(private readonly deps: PeerServiceDeps) {}

  /** This computer's name; the other computers show it on messages and files from here. */
  async computerName(): Promise<string> {
    return (await this.deps.store.load()).computerName ?? defaultComputerName();
  }

  async setComputerName(name: string): Promise<string> {
    await this.deps.store.setComputerName(name);
    return this.computerName();
  }

  /** Connects to every paired computer's wire (at startup, and after pairing or removing). */
  async syncSources(): Promise<void> {
    const hosts = await this.deps.store.list();
    const withTokens = (
      await Promise.all(hosts.map((host) => this.deps.store.get(host.id)))
    ).filter((host): host is PeerHost & { token: string } => host !== null);
    this.deps.syncSources?.(withTokens);
  }

  async list(): Promise<PeerComputer[]> {
    return (await this.deps.store.list()).map(asComputer);
  }

  /** Every paired computer with its workspaces; unreachable ones are listed, with why. */
  async overview(): Promise<PeerOverview[]> {
    const hosts = await this.deps.store.list();
    return Promise.all(
      hosts.map(async (host): Promise<PeerOverview> => {
        const computer = asComputer(host);
        try {
          const workspaces = await this.workspaces(host.id);
          return { computer, reachable: true, workspaces };
        } catch (error) {
          return {
            computer,
            reachable: false,
            error: error instanceof Error ? error.message : String(error),
            workspaces: [],
          };
        }
      })
    );
  }

  async workspaces(reference: string): Promise<PeerWorkspaceSummary[]> {
    const host = await this.resolve(reference);
    return peerWorkspaces(host);
  }

  async pair(input: { url: string; code: string; name?: string }): Promise<PeerComputer> {
    const url = normalizePeerUrl(input.url);
    const paired = await pairWithPeer({
      url,
      code: input.code,
      deviceName: await this.computerName(),
    });
    const existing = (await this.deps.store.list()).find((host) => host.url === url);
    if (existing) await this.deps.store.remove(existing.id);
    const host = await this.deps.store.add({
      name: input.name?.trim() || paired.computer,
      url,
      token: paired.token,
    });
    await this.syncSources();
    return asComputer(host);
  }

  async remove(id: string): Promise<void> {
    await this.deps.store.remove(id);
    await this.syncSources();
  }

  async rename(id: string, name: string): Promise<void> {
    await this.deps.store.rename(id, name.trim());
  }

  /** Types a message into a workspace on another computer, from `fromWorkspace` here. */
  async send(
    reference: string,
    input: {
      workspaceId: string;
      message: string;
      conversationId?: string;
      placement?: string;
      fromWorkspace?: string;
    }
  ) {
    const host = await this.resolve(reference);
    const sent = await sendToPeerWorkspace(host, {
      workspaceId: input.workspaceId,
      message: input.message,
      conversationId: input.conversationId,
      placement: input.placement,
      from: { computer: await this.computerName(), workspace: input.fromWorkspace },
    });
    return { computer: host.name, ...sent };
  }

  async upload(
    reference: string,
    input: { localPath: string; remotePath?: string; overwrite?: boolean }
  ) {
    const host = await this.resolve(reference);
    return { computer: host.name, ...(await uploadToPeer(host, input)) };
  }

  async download(
    reference: string,
    input: { remotePath: string; localPath?: string; overwrite?: boolean }
  ) {
    const host = await this.resolve(reference);
    return {
      computer: host.name,
      ...(await downloadFromPeer(host, { ...input, inbox: this.deps.inbox })),
    };
  }

  /** A paired computer by id or name. */
  private async resolve(reference: string): Promise<PeerHost & { token: string }> {
    const hosts = await this.deps.store.list();
    const wanted = reference.trim().toLowerCase();
    const match =
      hosts.find((host) => host.id === reference) ??
      hosts.find((host) => host.name.toLowerCase() === wanted);
    const found = match ? await this.deps.store.get(match.id) : null;
    if (!found) {
      throw new Error(
        hosts.length === 0
          ? 'No other computer is paired. Pair one in Settings → Other computers.'
          : `No paired computer called "${reference}". Paired: ${hosts.map((h) => h.name).join(', ')}.`
      );
    }
    return found;
  }
}

function defaultComputerName(): string {
  return hostname().replace(/\.(local|lan|home)$/i, '') || 'This computer';
}
