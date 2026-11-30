import { mkdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import {
  agentAccountEnv,
  ambientEnvOverrides,
  agentHomeEnvVar,
  type AgentAccounts,
} from '@core/primitives/agent-accounts/api/agent-accounts';

/**
 * The environment an agent account adds to its agent, with `~/` expanded and the account's home
 * folder created: some agents (Codex) refuse to start with a home folder that doesn't exist yet.
 */
export async function resolveAccountEnv(
  appSettings: { get(key: 'agentAccounts'): Promise<AgentAccounts> },
  providerId: string,
  accountId: string
): Promise<Record<string, string>> {
  const env = agentAccountEnv(
    await appSettings.get('agentAccounts'),
    providerId,
    accountId,
    homedir()
  );
  const homeVar = agentHomeEnvVar(providerId);
  if (homeVar && env[homeVar]) await mkdir(env[homeVar], { recursive: true });
  return env;
}

/**
 * The environment an agent's chat session runs with: what the shell chose is blanked, then the
 * agent's own settings, then its account's.
 * Every place that starts a chat session needs it, or the session ignores both.
 */
export function createProviderEnvResolver(deps: {
  providerSettings: {
    getItem(providerId: string): Promise<{ env?: Record<string, string> } | undefined>;
  };
  appSettings: { get(key: 'agentAccounts'): Promise<AgentAccounts> };
}): (providerId: string, accountId?: string) => Promise<Record<string, string> | undefined> {
  return async (providerId, accountId) => {
    const settings = (await deps.providerSettings.getItem(providerId))?.env;
    const account = accountId
      ? await resolveAccountEnv(deps.appSettings, providerId, accountId)
      : undefined;
    // What the shell chose is blanked first; the agent's settings and account then set their own.
    const env = { ...ambientEnvOverrides(providerId), ...settings, ...account };
    return Object.keys(env).length > 0 ? env : undefined;
  };
}
