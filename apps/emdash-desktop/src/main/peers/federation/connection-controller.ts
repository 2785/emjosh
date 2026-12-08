import { randomUUID } from 'node:crypto';
import {
  markDownloadFileOpen,
  type Connection,
  type Controller,
  type LiveSource,
  type WireFileMeta,
} from '@emdash/wire/rpc';

/**
 * A wire controller that answers by asking another computer over a wire connection: its calls
 * and live models, unchanged. File uploads and downloads stream through, one hop each way.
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
    call: async (path, input, meta) => {
      const upload = meta?.uploadFile;
      if (upload) {
        // The file arrives here as a stream; hand it on to the other computer.
        const channel = randomUUID();
        const { stream, bytes: _bytes, file: _file, cancel: _cancel, ...fileMeta } = upload;
        const producer = connection.openBlobProducer(channel, stream());
        try {
          return await connection.call(path, input, {
            signal: meta?.signal,
            upload: { channel, meta: fileMeta as WireFileMeta },
          });
        } finally {
          producer.close();
        }
      }
      const output = await connection.call(path, input, { signal: meta?.signal });
      const download = openedDownload(output);
      if (!download) return output;
      // The other computer opened a download channel to this one; pass its bytes on.
      const consumer = connection.openBlobConsumer(download.channel);
      meta?.signal?.addEventListener('abort', () => consumer.cancel(), { once: true });
      return { success: true, data: markDownloadFileOpen(download.meta, consumer.stream()) };
    },
    resolveLive: (topic) => source(topic),
    acquireLive: (topic) => {
      const live = source(topic);
      return { ready: async () => live, release: async () => {} };
    },
  };
}

/** A successful download reply: `{ success: true, data: { meta, channel } }` and nothing else. */
function openedDownload(output: unknown): { meta: WireFileMeta; channel: string } | null {
  if (typeof output !== 'object' || output === null) return null;
  const { success, data } = output as { success?: unknown; data?: unknown };
  if (success !== true || typeof data !== 'object' || data === null) return null;
  const keys = Object.keys(data).sort().join(',');
  const { meta, channel } = data as { meta?: unknown; channel?: unknown };
  if (keys !== 'channel,meta' || typeof channel !== 'string') return null;
  if (typeof meta !== 'object' || meta === null) return null;
  return { meta: meta as WireFileMeta, channel };
}
