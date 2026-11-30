import { describe, expect, it } from 'vitest';
import {
  accountColor,
  accountLoginCommand,
  accountsInUse,
  agentAccountEnv,
  ambientEnvOverrides,
  claudeVertexEnv,
  readClaudeVertex,
  withClaudeVertex,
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

  it('blanks the cloud, API-key and model settings of the shell for Claude only', () => {
    expect(ambientEnvOverrides('claude')).toMatchObject({
      CLAUDE_CODE_USE_VERTEX: '0',
      CLAUDE_CODE_USE_BEDROCK: '0',
      ANTHROPIC_VERTEX_PROJECT_ID: '',
      CLOUD_ML_REGION: '',
      ANTHROPIC_API_KEY: '',
      ANTHROPIC_BASE_URL: '',
    });
    expect(ambientEnvOverrides('codex')).toEqual({});
  });

  it('describes Claude on Vertex AI as three variables, and reads them back', () => {
    const env = claudeVertexEnv({ projectId: ' my-project ', region: '' });
    expect(env).toEqual({
      CLAUDE_CODE_USE_VERTEX: '1',
      ANTHROPIC_VERTEX_PROJECT_ID: 'my-project',
      CLOUD_ML_REGION: 'global',
    });
    expect(readClaudeVertex(env)).toEqual({ projectId: 'my-project', region: 'global' });
    expect(readClaudeVertex({ CLAUDE_CODE_USE_VERTEX: '0' })).toBeNull();
    expect(readClaudeVertex({})).toBeNull();
  });

  it('turns Vertex on or off in an environment without touching its other variables', () => {
    const on = withClaudeVertex({ FOO: 'bar' }, { projectId: 'p', region: 'us-east5' });
    expect(on).toEqual({
      FOO: 'bar',
      CLAUDE_CODE_USE_VERTEX: '1',
      ANTHROPIC_VERTEX_PROJECT_ID: 'p',
      CLOUD_ML_REGION: 'us-east5',
    });
    expect(withClaudeVertex(on, null)).toEqual({ FOO: 'bar' });
  });

  it('gives an account the same colour every time, from a fixed palette', () => {
    expect(accountColor('claude', 'work')).toBe(accountColor('claude', 'work'));
    expect(accountColor('claude', 'work')).toMatch(/^#[0-9a-f]{6}$/);
    const colours = new Set(
      ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j'].map((id) => accountColor('claude', id))
    );
    expect(colours.size).toBeGreaterThan(3);
  });

  it('collects the accounts in use by agent, once each, skipping the default login', () => {
    expect(
      accountsInUse([
        { providerId: 'claude', accountId: 'work' },
        { providerId: 'claude', accountId: 'work' },
        { providerId: 'claude' },
        { providerId: 'codex', accountId: 'me' },
        { providerId: 'claude', accountId: null },
      ])
    ).toEqual({ claude: ['work'], codex: ['me'] });
  });
});
