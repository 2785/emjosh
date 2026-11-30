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

  function setup() {
    const root = mkdtempSync(join(tmpdir(), 'provider-env-'));
    roots.push(root);
    const home = join(root, 'accounts', 'claude', 'work');
    const accounts: AgentAccounts = {
      claude: [{ id: 'work', name: 'Work', env: { CLAUDE_CONFIG_DIR: home, EXTRA: '1' } }],
    };
    const resolve = createProviderEnvResolver({
      providerSettings: {
        getItem: async (providerId) =>
          providerId === 'claude' ? { env: { FROM_SETTINGS: 'yes', EXTRA: '0' } } : undefined,
      },
      appSettings: { get: async () => accounts },
    });
    return { resolve, home };
  }

  it('gives the agent’s own settings when no account is picked', async () => {
    const { resolve, home } = setup();
    expect(await resolve('claude')).toEqual({ FROM_SETTINGS: 'yes', EXTRA: '0' });
    expect(await resolve('codex')).toBeUndefined();
    expect(existsSync(home)).toBe(false);
  });

  it('adds the account’s environment over the settings, and creates its home folder', async () => {
    const { resolve, home } = setup();
    expect(await resolve('claude', 'work')).toMatchObject({
      FROM_SETTINGS: 'yes',
      EXTRA: '1',
      CLAUDE_CONFIG_DIR: home,
      // A login account doesn't inherit a cloud setup from the shell.
      CLAUDE_CODE_USE_VERTEX: '0',
    });
    expect(existsSync(home)).toBe(true);
  });

  it('adds nothing for an account that no longer exists', async () => {
    const { resolve } = setup();
    expect(await resolve('claude', 'gone')).toEqual({ FROM_SETTINGS: 'yes', EXTRA: '0' });
  });
});
