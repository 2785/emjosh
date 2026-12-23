import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { EventSourcesService } from './event-sources-service';

describe('EventSourcesService', () => {
  it('stops polling what a source covers, and resumes when the script exits', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'event-sources-'));
    const script = join(dir, 'source.js');
    await writeFile(
      script,
      `console.log(JSON.stringify({ v: 1, type: 'hello', covers: ['https://gitlab.com/acme/'] }));
setTimeout(() => { console.error('signed out'); process.exit(1); }, 200);
`
    );
    const setCoverage = vi.fn(async (_prefixes: string[]) => {});
    const service = new EventSourcesService({
      configured: async () => [{ name: 's', command: script, enabled: true }],
      watchedUrls: async () => [],
      setCoverage,
      env: async () => process.env,
      nodePath: process.execPath,
      apply: async () => {},
      watching: async () => [],
      setWatches: async () => {},
      steer: async () => {},
      log: { warn: vi.fn(), info: vi.fn() },
    });

    await vi.waitFor(
      () => {
        const calls = setCoverage.mock.calls.map(([prefixes]) => prefixes);
        const covered = calls.findIndex((prefixes) => prefixes.length > 0);
        expect(calls[covered]).toEqual(['https://gitlab.com/acme/']);
        expect(calls.slice(covered + 1)).toContainEqual([]);
        expect(service.statuses()[0]?.lastError).toContain('signed out');
      },
      { timeout: 10_000 }
    );
    service.dispose();
    await rm(dir, { recursive: true, force: true });
  });
});
