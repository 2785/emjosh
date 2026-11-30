import { describe, expect, it } from 'vitest';
import {
  agentAccountEnv,
  findAgentAccount,
  newAgentAccount,
  slugifyAccountName,
  type AgentAccounts,
} from './agent-accounts';

const accounts: AgentAccounts = {
  claude: [
    { id: 'work', name: 'Work', env: { CLAUDE_CONFIG_DIR: '/home/me/.claude-work' } },
    { id: 'api', name: 'API key', env: { ANTHROPIC_API_KEY: 'k' } },
  ],
};

describe('agent accounts', () => {
  it('slugifies names into ids', () => {
    expect(slugifyAccountName('  Work (Team) ')).toBe('work-team');
    expect(slugifyAccountName('!!!')).toBe('');
  });

  it('finds an account by id or by name, case-insensitively, within its agent', () => {
    expect(findAgentAccount(accounts, 'claude', 'work')?.id).toBe('work');
    expect(findAgentAccount(accounts, 'claude', 'API KEY')?.id).toBe('api');
    expect(findAgentAccount(accounts, 'codex', 'work')).toBeUndefined();
    expect(findAgentAccount(undefined, 'claude', 'work')).toBeUndefined();
  });

  it('gives an account’s environment, and none without one or for an unknown one', () => {
    expect(agentAccountEnv(accounts, 'claude', 'work')).toEqual({
      CLAUDE_CONFIG_DIR: '/home/me/.claude-work',
    });
    expect(agentAccountEnv(accounts, 'claude', undefined)).toEqual({});
    expect(agentAccountEnv(accounts, 'claude', 'gone')).toEqual({});
  });

  it('creates an account with its own home folder for agents that have a home variable', () => {
    expect(
      newAgentAccount({
        accounts,
        providerId: 'codex',
        name: 'Work',
        homeRoot: '/home/me/emjosh/agent-accounts/',
      })
    ).toEqual({
      id: 'work',
      name: 'Work',
      env: { CODEX_HOME: '/home/me/emjosh/agent-accounts/codex/work' },
    });
  });

  it('creates an environment-only account for agents without a home variable', () => {
    expect(
      newAgentAccount({
        accounts,
        providerId: 'antigravity',
        name: 'Work',
        homeRoot: '/x',
        env: { GOOGLE_CLOUD_PROJECT: 'p' },
      }).env
    ).toEqual({ GOOGLE_CLOUD_PROJECT: 'p' });
  });

  it('refuses an empty name and a duplicate', () => {
    expect(() =>
      newAgentAccount({ accounts, providerId: 'claude', name: ' ', homeRoot: '/x' })
    ).toThrow('needs a name');
    expect(() =>
      newAgentAccount({ accounts, providerId: 'claude', name: 'work', homeRoot: '/x' })
    ).toThrow('already an account');
  });
});
