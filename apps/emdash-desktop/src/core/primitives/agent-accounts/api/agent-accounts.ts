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
  const env = accounts?.[providerId]?.find((candidate) => candidate.id === accountId)?.env ?? {};
  return home ? expandHomeInEnv(env, home) : env;
}

/**
 * Variables that choose how an agent signs in or which models it uses (a Vertex or Bedrock setup,
 * an API key, a gateway, model overrides). Emjosh doesn't pass the ones in the user's shell to the
 * agent: they are blanked here and only come back when set explicitly on the agent's settings or
 * on an account, so a work Vertex setup in the shell can't quietly override a login the user chose.
 */
const AMBIENT_OVERRIDES: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  claude: {
    CLAUDE_CODE_USE_VERTEX: '0',
    CLAUDE_CODE_USE_BEDROCK: '0',
    ANTHROPIC_VERTEX_PROJECT_ID: '',
    CLOUD_ML_REGION: '',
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

/** The variables to blank for an agent, under whatever its settings and account then set. */
export const ambientEnvOverrides = (providerId: string): Record<string, string> => ({
  ...AMBIENT_OVERRIDES[providerId],
});

/** Claude on Google Vertex AI: the variables Claude Code reads to bill a GCP project. */
export type ClaudeVertex = { projectId: string; region: string };

export const DEFAULT_VERTEX_REGION = 'global';

/** The environment for Claude on Vertex AI; credentials come from the machine's gcloud login. */
export function claudeVertexEnv(vertex: ClaudeVertex): Record<string, string> {
  return {
    CLAUDE_CODE_USE_VERTEX: '1',
    ANTHROPIC_VERTEX_PROJECT_ID: vertex.projectId.trim(),
    CLOUD_ML_REGION: vertex.region.trim() || DEFAULT_VERTEX_REGION,
  };
}

/** The Vertex setup an environment describes, or null when it doesn't turn Vertex on. */
export function readClaudeVertex(env: Record<string, string>): ClaudeVertex | null {
  const on = env.CLAUDE_CODE_USE_VERTEX;
  if (!on || on === '0' || on.toLowerCase() === 'false') return null;
  return {
    projectId: env.ANTHROPIC_VERTEX_PROJECT_ID ?? '',
    region: env.CLOUD_ML_REGION || DEFAULT_VERTEX_REGION,
  };
}

/** An environment with Vertex turned on from `vertex`, or off when null; other variables stay. */
export function withClaudeVertex(
  env: Record<string, string>,
  vertex: ClaudeVertex | null
): Record<string, string> {
  const {
    CLAUDE_CODE_USE_VERTEX: _use,
    ANTHROPIC_VERTEX_PROJECT_ID: _project,
    CLOUD_ML_REGION: _region,
    ...rest
  } = env;
  return vertex ? { ...rest, ...claudeVertexEnv(vertex) } : rest;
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

/** Distinct, readable on light and dark: the dot colours accounts get. */
const ACCOUNT_COLORS = [
  '#e5484d', // red
  '#f76b15', // orange
  '#e0a100', // amber
  '#30a46c', // green
  '#12a594', // teal
  '#3e63dd', // blue
  '#8e4ec6', // purple
  '#d6409f', // pink
] as const;

/** A stable colour for an account, so the same account is the same dot everywhere. */
export function accountColor(providerId: string, accountId: string): string {
  let hash = 0;
  for (const char of `${providerId}:${accountId}`) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return ACCOUNT_COLORS[hash % ACCOUNT_COLORS.length]!;
}

/** Account ids in use by agent: `{ claude: ['work'] }` from conversations' (provider, account) pairs. */
export function accountsInUse(
  pairs: Iterable<{ providerId: string; accountId?: string | null }>
): Record<string, string[]> {
  const result: Record<string, string[]> = {};
  for (const { providerId, accountId } of pairs) {
    if (!accountId) continue;
    const list = (result[providerId] ??= []);
    if (!list.includes(accountId)) list.push(accountId);
  }
  return result;
}
