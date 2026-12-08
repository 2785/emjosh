import type { Connection, Controller, LiveSource } from '@emdash/wire/rpc';

/**
 * A wire controller that answers by asking another computer over a wire connection: its calls
 * and live models, unchanged. Blob uploads are not forwarded.
 */
export function connectionController(connection: Connection): Controller {
  const source = (topic: string): LiveSource => ({
    snapshot: () => connection.snapshot(topic),
    subscribe: (cb, options) =>
      connection.attach(topic, cb, {
        onReattach: options?.onGap,
        onReattachError: options?.onError,
        signal: options?.signal,
      }),
  });
  return {
    call: (path, input, meta) => {
      if (meta?.uploadFile) {
        return Promise.reject(new Error('File uploads to another computer are not supported.'));
      }
      return connection.call(path, input, { signal: meta?.signal });
    },
    resolveLive: (topic) => source(topic),
    acquireLive: (topic) => {
      const live = source(topic);
      return { ready: async () => live, release: async () => {} };
    },
  };
}
