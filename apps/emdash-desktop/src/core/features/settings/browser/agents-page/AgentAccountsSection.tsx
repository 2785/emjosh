import { Button, Field, Input, Label } from '@emdash/ui/react/primitives';
import { Check, Copy, X } from 'lucide-react';
import React, { useState } from 'react';
import { hostRefFromConnectionId } from '@core/features/agents/api/browser/client';
import { AccountDot } from '@core/features/agents/contributions/browser/account-dot';
import { useAppSettingsKey } from '@core/features/settings/api/browser/use-app-settings-key';
import { openModal } from '@core/manifests/browser/modal-api';
import {
  accountLoginCommand,
  newAgentAccount,
  type AgentAccount,
} from '@core/primitives/agent-accounts/api/agent-accounts';
import type { AgentPayload } from '@core/primitives/agents/api';
import { VertexAiFields } from './VertexAiFields';

/** Where an account's own home folder goes; `~/` is expanded to the user's home when it is used. */
const ACCOUNT_HOME_ROOT = '~/emjosh/agent-accounts';

const shell = () => (navigator.userAgent.includes('Windows') ? 'powershell' : 'posix');

function AccountRow({
  agent,
  account,
  onRemove,
  onEnvChange,
}: {
  agent: AgentPayload;
  account: AgentAccount;
  onRemove: () => void;
  onEnvChange: (env: Record<string, string>) => void;
}) {
  const [copied, setCopied] = useState(false);
  const login = accountLoginCommand(agent.id, account, shell());
  const loginMethod =
    agent.capabilities.auth.kind === 'supported'
      ? agent.capabilities.auth.methods.find((method) => method.kind === 'cli-login')
      : undefined;
  const variables = Object.keys(account.env);

  return (
    <div className="space-y-2 rounded-md border border-border px-3 py-2">
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 truncate text-sm font-medium text-foreground">
            <AccountDot
              providerId={agent.id}
              accountId={account.id}
              label={`${agent.name} account “${account.name}”: workspaces on it bill to this login. The same colour marks them in the sidebar.`}
            />
            {account.name}
          </div>
          <div className="truncate font-mono text-xs text-foreground-muted">
            {variables.length ? variables.join(', ') : 'no variables'}
          </div>
        </div>
        {loginMethod && (
          <Button
            variant="secondary"
            size="sm"
            onClick={() =>
              void openModal('agentSignInModal', {
                providerId: agent.id,
                methodId: loginMethod.id,
                providerName: agent.name,
                account: { id: account.id, name: account.name },
                host: hostRefFromConnectionId(undefined),
              })
            }
          >
            Log in
          </Button>
        )}
        {login && (
          <Button
            variant="secondary"
            size="sm"
            title={login}
            onClick={() => {
              void navigator.clipboard.writeText(login).then(() => {
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              });
            }}
          >
            {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
            {copied ? 'Copied' : 'Copy command'}
          </Button>
        )}
        <button
          type="button"
          aria-label={`Remove ${account.name}`}
          title="Remove"
          className="inline-flex size-6 items-center justify-center rounded-full text-foreground-muted hover:text-foreground"
          onClick={onRemove}
        >
          <X className="size-3.5" aria-hidden="true" />
        </button>
      </div>
      {agent.id === 'claude' && <VertexAiFields env={account.env} onChange={onEnvChange} />}
    </div>
  );
}

/**
 * An agent's extra logins. A chat runs under the account picked when it is created, so its usage
 * bills there; the agent's default login is what runs when none is picked.
 */
export function AgentAccountsSection({ agent }: { agent: AgentPayload }) {
  const agentId = agent.id;
  const { value, update, isLoading } = useAppSettingsKey('agentAccounts');
  const accounts = value ?? {};
  const list = accounts[agentId] ?? [];
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);

  const add = () => {
    try {
      const account = newAgentAccount({
        accounts,
        providerId: agentId,
        name,
        homeRoot: ACCOUNT_HOME_ROOT,
      });
      update({ ...accounts, [agentId]: [...list, account] });
      setName('');
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const remove = (id: string) => {
    const rest = list.filter((account) => account.id !== id);
    const { [agentId]: _removed, ...others } = accounts;
    update(rest.length ? { ...others, [agentId]: rest } : others);
  };

  return (
    <Field.Root>
      <Label>Accounts</Label>
      <p className="text-xs text-foreground-muted">
        Extra logins for this agent, such as a work account beside a personal one. Pick one when you
        start a workspace and its usage bills there. Without one, the default login runs.
      </p>
      <div className="mt-2 space-y-2">
        {list.map((account) => (
          <AccountRow
            key={account.id}
            agent={agent}
            account={account}
            onRemove={() => remove(account.id)}
            onEnvChange={(env) =>
              update({
                ...accounts,
                [agentId]: list.map((candidate) =>
                  candidate.id === account.id ? { ...candidate, env } : candidate
                ),
              })
            }
          />
        ))}
        <div className="flex gap-2">
          <Input
            value={name}
            disabled={isLoading}
            placeholder="Account name, e.g. Work"
            onChange={(event) => {
              setName(event.target.value);
              setError(null);
            }}
            onKeyDown={(event) => event.key === 'Enter' && name.trim() && add()}
          />
          <Button variant="secondary" disabled={isLoading || !name.trim()} onClick={add}>
            Add account
          </Button>
        </div>
        {error && <p className="text-xs text-foreground-destructive">{error}</p>}
        {list.some((account) => accountLoginCommand(agentId, account)) && (
          <p className="text-xs text-foreground-muted">
            A new account has no login yet: press Log in to sign in to it. The copied command does
            the same in any terminal.
          </p>
        )}
      </div>
    </Field.Root>
  );
}
