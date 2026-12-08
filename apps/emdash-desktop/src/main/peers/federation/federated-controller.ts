import { stableStringify } from '@emdash/shared/util';
import {
  isDownloadFileOpenResult,
  markDownloadFileOpen,
  type LiveSnapshot,
  type LiveSource,
  type LiveUpdate,
  type WireFileMeta,
} from '@emdash/wire/rpc';
import type { CallMeta, Controller } from '@emdash/wire/rpc';
import { deltaFromPeer, fromPeer, idsIn, toPeer, uuidsInText } from './rewrite';

/** Another computer, as a wire controller, under the host name this app gives it. */
export type PeerSource = { host: string; controller: Controller };

/** Calls whose input is larger than this are not searched for ids; they go where they were going. */
const MAX_SEARCH_CHARS = 4 * 1024 * 1024;

/** Which peer each id found in its data belongs to; shared by everything that reads peer data. */
export type PeerOwnership = {
  /** UUIDs found in the peers' data, by the host they belong to. */
  owned: Map<string, string>;
  learn(host: string, value: unknown): void;
};

export function createPeerOwnership(): PeerOwnership {
  const owned = new Map<string, string>();
  return {
    owned,
    learn(host, value) {
      const found = new Set<string>();
      idsIn(value, found);
      for (const id of found) owned.set(id, host);
    },
  };
}

/**
 * The desktop wire, extended over the user's other computers. A request belongs to a peer when it
 * names the peer's host (a resource URI, a host reference, a connection id) or an id first seen in
 * something that peer sent (project, task and conversation ids are UUIDs). Everything else is this
 * computer's. Data crossing over is rewritten so the peer's local things belong to its host here.
 */
export function federate(
  local: Controller,
  peers: () => readonly PeerSource[],
  ownership: PeerOwnership = createPeerOwnership(),
  log: { warn(message: string, data?: unknown): void } = { warn() {} }
): Controller {
  /** Runs a request to a peer, noting in the log (once per failure) that it did not work. */
  const logged = async <T>(host: string, what: string, run: () => Promise<T>): Promise<T> => {
    try {
      return await run();
    } catch (error) {
      log.warn('Paired computer request failed', { host, what, error });
      throw error;
    }
  };

  const { owned, learn } = ownership;

  const peerFor = (text: string): PeerSource | undefined => {
    const sources = peers();
    if (sources.length === 0) return undefined;
    for (const source of sources) {
      if (text.includes(source.host) || text.includes(encodeURIComponent(source.host))) {
        return source;
      }
    }
    for (const id of uuidsInText(text)) {
      const host = owned.get(id);
      if (host) return sources.find((source) => source.host === host);
    }
    return undefined;
  };

  const searchable = (value: unknown): string => {
    try {
      const text = JSON.stringify(value) ?? '';
      return text.length > MAX_SEARCH_CHARS ? '' : text;
    } catch {
      return '';
    }
  };

  function remoteLive(source: PeerSource, topic: string): LiveSource {
    const upstream = toPeerTopic(topic, source.host);
    const open = () => {
      const live = source.controller.resolveLive(upstream);
      if (!live) throw new Error(`The other computer has no live model '${upstream}'.`);
      return live;
    };
    return {
      async snapshot() {
        const snapshot = await logged(source.host, `snapshot ${upstream}`, async () =>
          open().snapshot()
        );
        learn(source.host, snapshot.data);
        return { ...snapshot, data: fromPeer(snapshot.data, source.host) } as LiveSnapshot<unknown>;
      },
      subscribe(cb, options) {
        return logged(source.host, `subscribe ${upstream}`, async () =>
          open().subscribe((update: LiveUpdate) => {
            learn(source.host, update.delta);
            cb({ ...update, delta: deltaFromPeer(update.delta, source.host) });
          }, options)
        );
      },
    };
  }

  return {
    async call(path: string, input: unknown, meta?: CallMeta) {
      const source = peerFor(`${path}\n${searchable(input)}`);
      if (!source) return local.call(path, input, meta);
      const output = await logged(source.host, path, () =>
        source.controller.call(path, toPeer(input, source.host), meta)
      );
      if (isDownloadFileOpenResult(output)) {
        // A download's bytes stream on; only its description is translated.
        return {
          success: true,
          data: markDownloadFileOpen(
            fromPeer(output.data.meta, source.host) as WireFileMeta,
            output.data.source
          ),
        };
      }
      learn(source.host, output);
      return fromPeer(output, source.host);
    },
    resolveLive(topic: string) {
      const source = peerFor(topic);
      return source ? remoteLive(source, topic) : local.resolveLive(topic);
    },
    acquireLive(topic: string) {
      const source = peerFor(topic);
      if (!source) return local.acquireLive(topic);
      const live = remoteLive(source, topic);
      return { ready: async () => live, release: async () => {} };
    },
    dispose: () => local.dispose?.() ?? Promise.resolve(),
  };
}

/** A topic (`<model>` or `<model>|<key as JSON>`) with its key translated for the peer. */
function toPeerTopic(topic: string, host: string): string {
  const index = topic.indexOf('|');
  if (index === -1) return topic;
  const key = JSON.parse(topic.slice(index + 1)) as unknown;
  return `${topic.slice(0, index)}|${stableStringify(toPeer(key, host))}`;
}
