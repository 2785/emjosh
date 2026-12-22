import { promisify } from 'node:util';
import { brotliCompress, constants, gzip } from 'node:zlib';

const brotli = promisify(brotliCompress);
const gzipped = promisify(gzip);

/** Smaller responses aren't worth the headers. */
const MIN_BYTES = 1024;
const COMPRESSIBLE = /^(text\/|application\/(json|wasm|manifest\+json)|image\/svg)/;

export type Encoded = { encoding: 'br' | 'gzip'; body: Buffer };

/**
 * Compresses a response the client accepts it for, or returns null. `cacheKey` keeps the result
 * for files that never change (the hashed bundle), which are megabytes each.
 */
export function createCompressor() {
  const cache = new Map<string, Promise<Buffer>>();
  return async (
    body: Buffer,
    type: string,
    acceptEncoding: string | undefined,
    cacheKey?: string
  ): Promise<Encoded | null> => {
    if (body.length < MIN_BYTES || !COMPRESSIBLE.test(type)) return null;
    const accepted = (acceptEncoding ?? '').split(',').map((part) => part.split(';')[0]!.trim());
    const encoding = accepted.includes('br') ? 'br' : accepted.includes('gzip') ? 'gzip' : null;
    if (!encoding) return null;
    const key = cacheKey && `${encoding}:${cacheKey}`;
    let compressed = key ? cache.get(key) : undefined;
    if (!compressed) {
      compressed =
        encoding === 'br'
          ? brotli(body, { params: { [constants.BROTLI_PARAM_QUALITY]: 5 } })
          : gzipped(body);
      if (key) cache.set(key, compressed);
    }
    return { encoding, body: await compressed };
  };
}
