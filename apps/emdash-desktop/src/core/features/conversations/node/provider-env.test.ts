import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { AgentAccounts } from '@core/primitives/agent-accounts/api/agent-accounts';
import { createProviderEnvResolver } from './provider-env';

describe('createProviderEnvResolver', () => {
  const roots: string[] = [];
  afterEach(() => {
    for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
  });

  function setup(options: { settings?: Record<string, string> } = {}) {
    const root = mkdtempSync(join(tmpdir(), 'provider-env-'));
    roots.push(root);
    const home = join(root, 'accounts', 'claude', 'work');
    const accounts: AgentAccounts = {
      claude: [{ id: 'work', name: 'Work', env: { CLAUDE_CONFIG_DIR: home, EXTRA: '1' } }],
    };
    const resolve = createProviderEnvResolver({
      providerSettings: {
        getItem: async (providerId) =>
          providerId === 'claude'
            ? { env: { FROM_SETTINGS: 'yes', EXTRA: '0', ...options.settings } }
            : undefined,
      },
      appSettings: { get: async () => accounts },
    });
    return { resolve, home };
  }

  it('blanks what the shell chose for Claude, under the agent’s own settings', async () => {
    const { resolve, home } = setup();
    expect(await resolve('claude')).toMatchObject({
      CLAUDE_CODE_USE_VERTEX: '0',
      ANTHROPIC_API_KEY: '',
      FROM_SETTINGS: 'yes',
      EXTRA: '0',
    });
    expect(await resolve('codex')).toBeUndefined();
    expect(existsSync(home)).toBe(false);
  });

  it('adds the account’s environment over the settings, and creates its home folder', async () => {
    const { resolve, home } = setup();
    expect(await resolve('claude', 'work')).toMatchObject({
      FROM_SETTINGS: 'yes',
      EXTRA: '1',
      CLAUDE_CONFIG_DIR: home,
      CLAUDE_CODE_USE_VERTEX: '0',
    });
    expect(existsSync(home)).toBe(true);
  });

  it('lets the settings or an account turn Vertex back on explicitly', async () => {
    const { resolve } = setup({ settings: { CLAUDE_CODE_USE_VERTEX: '1' } });
    expect(await resolve('claude')).toMatchObject({ CLAUDE_CODE_USE_VERTEX: '1' });
  });

  it('adds nothing for an account that no longer exists', async () => {
    const { resolve } = setup();
    expect(await resolve('claude', 'gone')).toMatchObject({ FROM_SETTINGS: 'yes', EXTRA: '0' });
  });
});
