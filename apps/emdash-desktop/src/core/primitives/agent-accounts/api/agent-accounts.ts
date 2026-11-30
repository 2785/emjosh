/**
 * Agent accounts: extra logins for an agent (a work Claude beside a personal one), each its own
 * environment applied to the agent's process, so usage bills to the account that was picked.
 * An agent with no account picked runs as it always did.
 */
export type AgentAccount = {
  /** Stable, lowercase slug; unique within its agent. */
  id: string;
  /** Shown in menus, e.g. "Work". */
  name: string;
  /** Variables set on the agent's process, e.g. { CLAUDE_CONFIG_DIR: '/Users/me/.claude-work' }. */
  env: Record<string, string>;
};

/** Accounts by agent (provider id). */
export type AgentAccounts = Record<string, AgentAccount[]>;

/**
 * The variable that points an agent at its own home folder (login, settings, history). A fresh
 * folder is a separate login, so one binary serves several accounts. Agents without an entry log in
 * through their own environment variables (an API key, a cloud profile) added to the account.
 */
export const AGENT_HOME_ENV_VARS: Readonly<Record<string, string>> = {
  claude: 'CLAUDE_CONFIG_DIR',
  codex: 'CODEX_HOME',
  copilot: 'COPILOT_HOME',
  kimi: 'KIMI_CODE_HOME',
  kiro: 'KIRO_HOME',
  mistral: 'VIBE_HOME',
  qwen: 'QWEN_HOME',
  pi: 'PI_CODING_AGENT_DIR',
};

export const agentHomeEnvVar = (providerId: string): string | undefined =>
  AGENT_HOME_ENV_VARS[providerId];

export function slugifyAccountName(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
}

/** An account by id or (case-insensitive) name. */
export function findAgentAccount(
  accounts: AgentAccounts | undefined,
  providerId: string,
  reference: string
): AgentAccount | undefined {
  const wanted = reference.trim().toLowerCase();
  return accounts?.[providerId]?.find(
    (account) => account.id === wanted || account.name.toLowerCase() === wanted
  );
}

/** Values starting with `~/` are relative to the home folder; the process env has no shell to expand them. */
export function expandHomeInEnv(env: Record<string, string>, home: string): Record<string, string> {
  const root = home.replace(/[\\/]+$/, '');
  return Object.fromEntries(
    Object.entries(env).map(([name, value]) => [
      name,
      value.startsWith('~/') ? `${root}/${value.slice(2)}` : value,
    ])
  );
}

/**
 * The environment an account adds to its agent's process, with `~/` values expanded against
 * `home`; none for an unknown account.
 */
export function agentAccountEnv(
  accounts: AgentAccounts | undefined,
  providerId: string,
  accountId: string | undefined,
  home?: string
): Record<string, string> {
  if (!accountId) return {};
  const account = accounts?.[providerId]?.find((candidate) => candidate.id === accountId);
  if (!account) return {};
  const env = { ...loginIsolationEnv(providerId, account), ...account.env };
  return home ? expandHomeInEnv(env, home) : env;
}

/**
 * Variables that make an agent sign in some other way than through its login folder. An account
 * with its own home folder is a login account, so these are blanked for it: otherwise a cloud or
 * API-key setup inherited from the user's shell (a work Vertex, say) silently overrides the login
 * the account was made for. An account that sets one of them itself keeps its own value.
 */
const LOGIN_OVERRIDES: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  claude: {
    CLAUDE_CODE_USE_VERTEX: '0',
    CLAUDE_CODE_USE_BEDROCK: '0',
    ANTHROPIC_API_KEY: '',
    ANTHROPIC_AUTH_TOKEN: '',
    ANTHROPIC_BASE_URL: '',
    ANTHROPIC_MODEL: '',
    ANTHROPIC_SMALL_FAST_MODEL: '',
    ANTHROPIC_DEFAULT_OPUS_MODEL: '',
    ANTHROPIC_DEFAULT_SONNET_MODEL: '',
    ANTHROPIC_DEFAULT_HAIKU_MODEL: '',
  },
};

function loginIsolationEnv(providerId: string, account: AgentAccount): Record<string, string> {
  const homeVar = agentHomeEnvVar(providerId);
  if (!homeVar || !account.env[homeVar]) return {};
  return { ...LOGIN_OVERRIDES[providerId] };
}

/** The command that logs an agent in, for the agents whose CLI has one. */
const LOGIN_COMMANDS: Readonly<Record<string, string>> = {
  claude: 'claude auth login',
  codex: 'codex login',
  copilot: 'copilot login',
};

/**
 * A terminal command that logs in to an account: the agent's login command with the account's
 * home variable set. `~/` becomes the shell's home. Undefined when the agent has no login command
 * or the account has no home variable (it signs in through its other variables instead).
 */
export function accountLoginCommand(
  providerId: string,
  account: AgentAccount,
  shell: 'posix' | 'powershell' = 'posix'
): string | undefined {
  const command = LOGIN_COMMANDS[providerId];
  const homeVar = agentHomeEnvVar(providerId);
  const value = homeVar ? account.env[homeVar] : undefined;
  if (!command || !homeVar || !value) return undefined;
  if (shell === 'powershell') {
    const path = value.startsWith('~/') ? `$HOME\\${value.slice(2).replace(/\//g, '\\')}` : value;
    return `$env:${homeVar}="${path}"; ${command}`;
  }
  const path = value.startsWith('~/') ? `$HOME/${value.slice(2)}` : value;
  return `${homeVar}="${path}" ${command}`;
}

/**
 * A new account for an agent: named, with its own home folder under `homeRoot` when the agent has
 * a home variable (the folder is created at login). Throws when the name is unusable or taken.
 */
export function newAgentAccount(input: {
  accounts: AgentAccounts | undefined;
  providerId: string;
  name: string;
  /** Folder that holds one subfolder per account, e.g. ~/emjosh/agent-accounts. */
  homeRoot: string;
  env?: Record<string, string>;
}): AgentAccount {
  const name = input.name.trim();
  const id = slugifyAccountName(name);
  if (!id) throw new Error('An account needs a name.');
  if (input.accounts?.[input.providerId]?.some((account) => account.id === id)) {
    throw new Error(`There is already an account called "${name}" for this agent.`);
  }
  const homeVar = agentHomeEnvVar(input.providerId);
  const home = `${input.homeRoot.replace(/[\\/]+$/, '')}/${input.providerId}/${id}`;
  return { id, name, env: { ...(homeVar ? { [homeVar]: home } : {}), ...input.env } };
}
