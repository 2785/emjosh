import { Tooltip } from '@emdash/ui/react/primitives';
import { observer } from 'mobx-react-lite';
import { useAgentMetadata } from '@core/features/agents/api/browser/use-agent-metadata';
import { AccountDot } from '@core/features/agents/contributions/browser/account-dot';
import { conversationRegistry } from '@core/features/conversations/api/browser/stores/conversation-registry';
import { useAppSettingsKey } from '@core/features/settings/api/browser/use-app-settings-key';
import { type TaskStore } from '@core/features/tasks/api/browser/stores/task-store';
import { accountsInUse } from '@core/primitives/agent-accounts/api/agent-accounts';
import { isProvisioned, isUnregistered } from '@core/primitives/task-state/browser/task-state';
import type { Task } from '@core/primitives/tasks/api';

/** The accounts a task's chats run under, by agent; empty when every chat uses a default login. */
function taskAccounts(task: TaskStore): Record<string, string[]> {
  if (isUnregistered(task)) return {};
  if (isProvisioned(task)) {
    const manager = conversationRegistry.get(task.data.id);
    if (manager) {
      return accountsInUse(
        Array.from(manager.conversations.values(), (conversation) => ({
          providerId: conversation.data.providerId,
          accountId: conversation.data.accountId,
        }))
      );
    }
  }
  return (task.data as Task).accounts ?? {};
}

/**
 * A coloured dot per agent account a task runs under, so a workspace on a non-default login (a
 * personal Claude next to the work one) shows it at a glance; nothing for default-login tasks.
 */
export const SidebarTaskAccountDots = observer(function SidebarTaskAccountDots({
  task,
}: {
  task: TaskStore;
}) {
  const { value: settings } = useAppSettingsKey('agentAccounts');
  const { data: agents } = useAgentMetadata();
  const entries = Object.entries(taskAccounts(task)).flatMap(([providerId, ids]) =>
    ids.map((accountId) => {
      const account = settings?.[providerId]?.find((candidate) => candidate.id === accountId);
      const agent = agents?.find((candidate) => candidate.id === providerId)?.name ?? providerId;
      return { providerId, accountId, label: `${agent} account: ${account?.name ?? accountId}` };
    })
  );
  if (entries.length === 0) return null;
  const label = entries.map((entry) => entry.label).join(', ');

  return (
    <Tooltip.Root>
      <Tooltip.Trigger
        render={
          <span
            aria-label={label}
            data-testid="sidebar-account-dots"
            className="flex shrink-0 items-center gap-0.5"
          />
        }
      >
        {entries.map(({ providerId, accountId }) => (
          <AccountDot
            key={`${providerId}:${accountId}`}
            providerId={providerId}
            accountId={accountId}
          />
        ))}
      </Tooltip.Trigger>
      <Tooltip.Content>
        {label}
        <br />
        This workspace's usage bills to that login, not your default one.
      </Tooltip.Content>
    </Tooltip.Root>
  );
});
