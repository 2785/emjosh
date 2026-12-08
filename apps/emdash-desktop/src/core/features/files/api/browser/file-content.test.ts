import type { HostFileRef } from '@emdash/core/primitives/path/api';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const readBytes = vi.fn();
vi.mock('./client', () => ({
  getFilesClient: async () => ({ fs: { readBytes } }),
}));

import { MAX_PREVIEW_BYTES, readFileBlob, readImageFile } from './file-content';

const ref = {
  host: { type: 'local', id: 'local' },
  path: { root: { kind: 'posix' }, segments: ['tmp', 'a.png'] },
} as unknown as HostFileRef;

class FakeFileReader {
  result = 'data:image/png;base64,AQID';
  private onLoad: (() => void) | undefined;
  addEventListener(type: string, listener: () => void) {
    if (type === 'load') this.onLoad = listener;
  }
  readAsDataURL() {
    queueMicrotask(() => this.onLoad?.());
  }
}

describe('previewing a file’s bytes', () => {
  beforeEach(() => {
    vi.stubGlobal('FileReader', FakeFileReader);
    readBytes.mockReset().mockResolvedValue({
      success: true,
      data: {
        bytes: async () => new Uint8Array([1, 2, 3]),
        meta: { mimeType: 'image/png', totalSize: 3, truncated: false },
      },
    });
  });

  it('asks for more than the 200 KB default, so images and PDFs are not cut off', async () => {
    await readImageFile(ref);
    await readFileBlob(ref, 'application/pdf');
    for (const [input] of readBytes.mock.calls) {
      expect(input.options).toEqual({ maxBytes: MAX_PREVIEW_BYTES });
    }
    expect(readBytes).toHaveBeenCalledTimes(2);
    expect(MAX_PREVIEW_BYTES).toBeGreaterThan(200 * 1024);
  });
});
