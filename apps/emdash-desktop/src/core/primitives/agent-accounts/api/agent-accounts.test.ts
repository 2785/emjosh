import { describe, expect, it } from 'vitest';
import {
  accountLoginCommand,
  agentAccountEnv,
  expandHomeInEnv,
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
    expect(agentAccountEnv(accounts, 'claude', 'work')).toMatchObject({
      CLAUDE_CONFIG_DIR: '/home/me/.claude-work',
    });
    expect(agentAccountEnv(accounts, 'claude', 'api')).toEqual({ ANTHROPIC_API_KEY: 'k' });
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

  it('expands ~/ values against the home folder, leaving the rest alone', () => {
    expect(expandHomeInEnv({ A: '~/x/y', B: '/abs', C: 'k~/z' }, '/Users/me/')).toEqual({
      A: '/Users/me/x/y',
      B: '/abs',
      C: 'k~/z',
    });
    expect(
      agentAccountEnv(
        { claude: [{ id: 'w', name: 'W', env: { CLAUDE_CONFIG_DIR: '~/.claude-w' } }] },
        'claude',
        'w',
        '/Users/me'
      )
    ).toMatchObject({ CLAUDE_CONFIG_DIR: '/Users/me/.claude-w' });
  });

  it('builds the login command for an account, for POSIX shells and PowerShell', () => {
    const account = {
      id: 'work',
      name: 'Work',
      env: { CLAUDE_CONFIG_DIR: '~/emjosh/agent-accounts/claude/work' },
    };
    expect(accountLoginCommand('claude', account)).toBe(
      'CLAUDE_CONFIG_DIR="$HOME/emjosh/agent-accounts/claude/work" claude auth login'
    );
    expect(accountLoginCommand('claude', account, 'powershell')).toBe(
      '$env:CLAUDE_CONFIG_DIR="$HOME\\emjosh\\agent-accounts\\claude\\work"; claude auth login'
    );
    expect(accountLoginCommand('antigravity', account)).toBeUndefined();
    expect(accountLoginCommand('claude', { ...account, env: {} })).toBeUndefined();
  });

  it('blanks inherited cloud and API-key settings for a login account, unless it sets them', () => {
    const login = agentAccountEnv(accounts, 'claude', 'work');
    expect(login).toMatchObject({
      CLAUDE_CODE_USE_VERTEX: '0',
      CLAUDE_CODE_USE_BEDROCK: '0',
      ANTHROPIC_API_KEY: '',
      ANTHROPIC_BASE_URL: '',
    });

    const vertex: AgentAccounts = {
      claude: [
        {
          id: 'v',
          name: 'V',
          env: { CLAUDE_CONFIG_DIR: '/x', CLAUDE_CODE_USE_VERTEX: '1' },
        },
      ],
    };
    expect(agentAccountEnv(vertex, 'claude', 'v')).toMatchObject({ CLAUDE_CODE_USE_VERTEX: '1' });

    // Agents without a table, and accounts without a home folder, add nothing of their own.
    const other: AgentAccounts = { codex: [{ id: 'c', name: 'C', env: { CODEX_HOME: '/c' } }] };
    expect(agentAccountEnv(other, 'codex', 'c')).toEqual({ CODEX_HOME: '/c' });
  });
});
