import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SourceMessage } from '@core/primitives/event-sources/api/protocol';
import { SCRIPT_TYPES_FILE } from '@core/primitives/event-sources/api/script-types';
import { scriptPath, SourceProcess } from './source-process';

const cleanups: (() => unknown)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
});

describe('scriptPath', () => {
  it('takes a lone script file, and leaves commands to the shell', () => {
    expect(scriptPath('/x/adapter.ts')).toBe('/x/adapter.ts');
    expect(scriptPath('~/adapter.mjs')).toMatch(/\/adapter\.mjs$/);
    expect(scriptPath('python3 /x/adapter.py')).toBeNull();
    expect(scriptPath('/x/run.js | tee log')).toBeNull();
  });
});

describe('SourceProcess', () => {
  it('runs a TypeScript source, sends it what to watch and drops invalid lines', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'event-source-'));
    cleanups.push(() => rm(dir, { recursive: true, force: true }));
    const script = join(dir, 'adapter.ts');
    await writeFile(
      script,
      `import { createInterface } from 'node:readline';
const url: string = 'https://github.com/acme/ui/pull/3';
console.log('not an event');
createInterface({ input: process.stdin }).on('line', (line: string) => {
  const { urls } = JSON.parse(line) as { urls: string[] };
  console.log(JSON.stringify({ v: 1, type: 'hello', covers: urls }));
});
`
    );
    const messages: SourceMessage[] = [];
    const source = new SourceProcess('test', script, {
      env: async () => process.env,
      nodePath: process.execPath,
      onMessage: (message) => messages.push(message),
      onStop: () => {},
      log: { warn: vi.fn(), info: vi.fn() },
    });
    cleanups.unshift(() => source.stop());
    source.watch(['https://github.com/acme/ui/pull/3']);

    await vi.waitFor(() => expect(messages).toHaveLength(1), { timeout: 10_000 });
    expect(messages[0]).toEqual({
      v: 1,
      type: 'hello',
      covers: ['https://github.com/acme/ui/pull/3'],
    });
    expect(source.status.rejected).toBe(1);
    expect(source.status.lastRejected?.reason).toBe('not JSON');
    expect(await readFile(join(dir, SCRIPT_TYPES_FILE), 'utf8')).toContain('SourceMessage');
  });
});
