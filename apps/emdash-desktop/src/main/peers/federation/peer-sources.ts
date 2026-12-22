import {
  connect,
  reconnectingTransport,
  socketTransport,
  type Connection,
  type Controller,
  type LiveSource,
  type SocketLike,
  type WireTransport,
} from '@emdash/wire/rpc';
import { WebSocket as WsClientImpl } from 'ws';
import type { Project } from '@core/primitives/projects/api';
import type { PeerHost } from '../peer-hosts-store';
import { connectionController } from './connection-controller';
import type { PeerOwnership, PeerSource } from './federated-controller';
import { fromPeer } from './rewrite';

/** The part of the `ws` package's client used here (the package ships no types). */
type WsClient = SocketLike & { once(event: string, listener: () => void): void };
const WsClient = WsClientImpl as unknown as new (
  url: string,
  options: { headers: Record<string, string> }
) => WsClient;

const PROJECT_LIST_TOPIC = 'projects.projectList.list';
const PROJECT_LIST_TIMEOUT_MS = 3000;

function withTimeout<T>(value: T | Promise<T>, ms: number): Promise<T> {
  const promise = Promise.resolve(value);
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Timed out')), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    );
  });
}

/** The name this app gives a paired computer as a remote host. */
export const peerHostName = (id: string) => `peer-${id}`;

type Entry = {
  url: string;
  token: string;
  source: PeerSource;
  close(): void;
};

/**
 * Wire connections to the paired computers' desktop wires, opened on first use and kept across
 * network drops. Offers the computers as federation sources and lists their projects.
 */
export class PeerSources {
  private readonly entries = new Map<string, Entry>();
  private sources: PeerSource[] = [];
  private projectCache = new Map<string, Project[]>();
  private readonly changeListeners = new Set<() => void>();
  private readonly watchers = new Map<string, () => void>();

  constructor(
    private readonly ownership: PeerOwnership,
    private readonly log: { warn(message: string, data?: unknown): void } = { warn() {} }
  ) {}

  /** The computers as federation sources; stable between refreshes. */
  list(): readonly PeerSource[] {
    return this.sources;
  }

  /** Called when a peer's project list may have changed. */
  onProjectsChanged(listener: () => void): () => void {
    this.changeListeners.add(listener);
    return () => this.changeListeners.delete(listener);
  }

  /** Brings the connections in line with the paired computers (added, removed, re-paired). */
  refresh(hosts: readonly (PeerHost & { token: string })[]): void {
    const wanted = new Set<string>();
    for (const host of hosts) {
      const name = peerHostName(host.id);
      wanted.add(name);
      const existing = this.entries.get(name);
      if (existing && existing.url === host.url && existing.token === host.token) continue;
      existing?.close();
      this.entries.set(name, this.open(name, host.url, host.token));
      this.watch(name);
    }
    for (const [name, entry] of this.entries) {
      if (wanted.has(name)) continue;
      entry.close();
      this.entries.delete(name);
      this.watchers.get(name)?.();
      this.watchers.delete(name);
      this.projectCache.delete(name);
    }
    this.sources = [...this.entries.values()].map((entry) => entry.source);
    this.notify();
  }

  /** The projects on every paired computer, as remote-host projects; last known when offline. */
  async projects(): Promise<Project[]> {
    await Promise.all(
      this.sources.map(async (source) => {
        try {
          // An unreachable computer must not hold up the project list: its last known projects stay.
          const snapshot = await withTimeout(
            source.controller.resolveLive(PROJECT_LIST_TOPIC)!.snapshot(),
            PROJECT_LIST_TIMEOUT_MS
          );
          const data = fromPeer(snapshot.data, source.host) as { projects?: Project[] };
          // A computer paired back with this one lists its peers' projects too, this computer's
          // among them. Those are dropped before anything is learned from the list.
          const own = (data.projects ?? []).filter(
            (project) =>
              project.type !== 'ssh' ||
              !project.connectionId.startsWith('peer-') ||
              project.connectionId === source.host
          );
          this.ownership.learn(source.host, own);
          this.projectCache.set(source.host, own);
        } catch (error) {
          this.log.warn('Could not read a paired computer’s projects', {
            host: source.host,
            error,
          });
        }
      })
    );
    return this.sources.flatMap((source) => this.projectCache.get(source.host) ?? []);
  }

  dispose(): void {
    for (const entry of this.entries.values()) entry.close();
    for (const stop of this.watchers.values()) stop();
    this.entries.clear();
    this.watchers.clear();
    this.sources = [];
  }

  private notify() {
    for (const listener of [...this.changeListeners]) listener();
  }

  /** Re-reads a computer's projects whenever its list changes. */
  private watch(host: string) {
    this.watchers.get(host)?.();
    const source = this.entries.get(host)?.source;
    if (!source) return;
    let stopped = false;
    let unsubscribe: (() => void) | undefined;
    void (async () => {
      try {
        const live = source.controller.resolveLive(PROJECT_LIST_TOPIC)!;
        const stop = await live.subscribe(() => this.notify());
        if (stopped) stop();
        else unsubscribe = stop;
      } catch (error) {
        this.log.warn('Could not watch a paired computer’s projects', { host, error });
      }
    })();
    this.watchers.set(host, () => {
      stopped = true;
      unsubscribe?.();
    });
  }

  private open(host: string, url: string, token: string): Entry {
    const origin = new URL(url).origin;
    const wsUrl = `${origin.replace(/^http/, 'ws')}/wire`;
    let connection: Promise<Connection> | undefined;
    let transport: (WireTransport & { close?(): void }) | undefined;
    const get = () => {
      connection ??= (async () => {
        const reconnecting = reconnectingTransport(
          () =>
            new Promise<WireTransport>((resolve, reject) => {
              const socket = new WsClient(wsUrl, {
                headers: { Authorization: `Bearer ${token}`, Origin: origin },
              });
              socket.once('open', () => resolve(socketTransport(socket)));
              socket.once('error', () => reject(new Error('The other computer is unreachable')));
            }),
          { backoffMs: [500, 1000, 2000, 5000, 15_000] }
        );
        transport = reconnecting as unknown as typeof transport;
        await reconnecting.ready();
        return connect(reconnecting);
      })();
      connection.catch(() => {
        connection = undefined;
      });
      return connection;
    };
    return {
      url,
      token,
      source: { host, controller: lazyController(get) },
      close: () => {
        void connection?.then((c) => c.dispose()).catch(() => {});
        (transport as { close?(): void } | undefined)?.close?.();
      },
    };
  }
}

/** A controller whose connection is made on first use. */
function lazyController(get: () => Promise<Connection>): Controller {
  const live = (topic: string): LiveSource => ({
    snapshot: async () => (await controllerOf(get)).resolveLive(topic)!.snapshot(),
    subscribe: async (cb, options) =>
      (await controllerOf(get)).resolveLive(topic)!.subscribe(cb, options),
  });
  return {
    call: async (path, input, meta) => (await controllerOf(get)).call(path, input, meta),
    resolveLive: live,
    acquireLive: (topic) => {
      const source = live(topic);
      return { ready: async () => source, release: async () => {} };
    },
  };
}

const controllerOf = async (get: () => Promise<Connection>) => connectionController(await get());
