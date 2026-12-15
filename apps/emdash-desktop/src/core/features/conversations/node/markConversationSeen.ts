import { conversationWireEvents } from '@core/features/conversations/api/node';
import { createConversationRegistry } from '@core/features/conversations/api/node/registry';
import type { AppDb } from '@core/services/app-db/node/db';

/**
 * Seen-state is a device-local client annotation (spec §3.2) — never a host fact. Every window
 * is told, so one that loaded the conversation before it was looked at stops showing it unseen.
 */
export async function markConversationSeen(db: AppDb, conversationId: string): Promise<void> {
  const registry = createConversationRegistry(db);
  registry.annotate(conversationId, { agentStatusSeen: 1 });
  const row = registry.getLive(conversationId);
  if (row?.taskId && row.projectId) {
    conversationWireEvents.emit(undefined, {
      type: 'seen',
      conversationId,
      taskId: row.taskId,
      projectId: row.projectId,
    });
  }
}
