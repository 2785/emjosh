import { randomUUID } from 'node:crypto';
import type { AppApi } from './app-api';

const LOCAL_HOST = 'local:local';

export type TaskConversation = {
  id: string;
  provider: string;
  title: string;
  type: string | null;
};

export type WorkspaceConversationsDeps = {
  appApi: AppApi;
  /** A workspace's conversations, oldest first. */
  taskConversations(taskId: string): Promise<TaskConversation[]>;
  projectIdOf(taskId: string): Promise<string | null>;
  /** Starts a chat's agent session (resuming it) when it isn't running; throws on failure. */
  startSession?(conversationId: string): Promise<void>;
  /** An agent account's id from its id or name; throws when unknown. */
  resolveAccount?(providerId: string, reference: string): Promise<string>;
};

export type PromptPlacement = 'auto' | 'queue' | 'steer' | 'interrupt';

type ConfigOption = {
  id: string;
  name?: string;
  category?: string;
  type?: string;
  currentValue?: string | boolean;
  options?: { value: string; name?: string; description?: string }[];
};

type SessionConfig = {
  options?: ConfigOption[];
  configuredOptions?: Record<string, string | boolean>;
};

export type ConversationSettings = {
  conversationId: string;
  provider: string;
  title: string;
  /** False when the chat's agent session is not running, so its options can't be listed. */
  running: boolean;
  note?: string;
  options: {
    id: string;
    name: string;
    kind: string;
    current: string | boolean | null;
    values?: { value: string; name: string }[];
  }[];
};

const isAcp = (conversation: TaskConversation) => (conversation.type ?? 'acp') === 'acp';

/**
 * What a user does in a workspace's chat from the app (change the model, effort or permission
 * mode, type a message, stop a turn, start another agent), as operations on the workspace's
 * conversations. Without a conversation id, the workspace's most recent chat is the one meant.
 */
export class WorkspaceConversations {
  constructor(private readonly deps: WorkspaceConversationsDeps) {}

  async settings(taskId: string, conversationId?: string): Promise<ConversationSettings[]> {
    const conversations = await this.select(taskId, conversationId, { all: true });
    return Promise.all(conversations.map((conversation) => this.settingsOf(conversation)));
  }

  /**
   * Applies session settings to a chat, live when its session runs. `forbidMode` refuses a
   * permission-mode change (an agent changing its own).
   */
  async updateSettings(
    taskId: string,
    input: {
      conversationId?: string;
      options: Record<string, string | boolean>;
      saveAsDefault?: boolean;
      forbidMode?: boolean;
    }
  ): Promise<{
    conversationId: string;
    applied: string[];
    failed: { id: string; error: string }[];
  }> {
    const [conversation] = await this.select(taskId, input.conversationId);
    if (!conversation) throw new Error('This workspace has no agent chat.');
    // Options live in the running session, so a closed chat is started (resumed) first.
    await this.deps.startSession?.(conversation.id);
    const known = await this.settingsOf(conversation);
    const applied: string[] = [];
    const failed: { id: string; error: string }[] = [];
    for (const [id, value] of Object.entries(input.options)) {
      const option = known.options.find((candidate) => candidate.id === id);
      if (input.forbidMode && (option?.kind === 'mode' || id === 'mode')) {
        failed.push({
          id,
          error: "An agent can't change its own permission mode; ask the user, or the lead.",
        });
        continue;
      }
      if (option?.values && !option.values.some((choice) => choice.value === value)) {
        failed.push({
          id,
          error: `Not an option of ${id}. Choose from: ${option.values.map((c) => c.value).join(', ')}.`,
        });
        continue;
      }
      try {
        await this.call('conversations.acp.setOption', {
          conversationId: conversation.id,
          configId: id,
          value,
        });
        applied.push(id);
      } catch (error) {
        failed.push({ id, error: error instanceof Error ? error.message : String(error) });
      }
    }
    if (input.saveAsDefault && applied.length > 0) {
      await this.call('conversations.providerSettings.patch', {
        host: LOCAL_HOST,
        providerId: conversation.provider,
        patch: {
          transport: 'acp',
          options: Object.fromEntries(applied.map((id) => [id, input.options[id]!])),
        },
      });
    }
    return { conversationId: conversation.id, applied, failed };
  }

  async send(
    taskId: string,
    input: { message: string; conversationId?: string; placement?: PromptPlacement }
  ): Promise<{ conversationId: string; sent: true }> {
    const text = input.message.trim();
    if (!text) throw new Error('The message is empty.');
    const [conversation] = await this.select(taskId, input.conversationId);
    if (!conversation) throw new Error('This workspace has no agent chat.');
    // A closed chat is started first; the message then waits behind a running turn or goes in.
    await this.deps.startSession?.(conversation.id);
    await this.call('conversations.acp.sendPrompt', {
      conversationId: conversation.id,
      promptId: randomUUID(),
      prompt: { text },
      // A message between workspaces goes into the running turn when the agent takes it (as the
      // tools say), rather than waiting behind it.
      placement:
        input.placement === undefined || input.placement === 'auto' ? 'steer' : input.placement,
    });
    return { conversationId: conversation.id, sent: true };
  }

  async stop(taskId: string, conversationId?: string): Promise<{ stopped: string[] }> {
    const conversations = await this.select(taskId, conversationId, { all: !conversationId });
    const stopped: string[] = [];
    for (const conversation of conversations) {
      // Only a running session has a turn to stop.
      if (!(await this.isRunning(conversation.id))) continue;
      await this.call('conversations.acp.cancelTurn', { conversationId: conversation.id });
      stopped.push(conversation.id);
    }
    return { stopped };
  }

  /** Starts another agent chat in a workspace, like the new-chat button. */
  async addAgent(
    taskId: string,
    input: {
      provider: string;
      title?: string;
      prompt?: string;
      options?: Record<string, string | boolean>;
      /** Agent account (id or name) the chat runs under. */
      account?: string;
    }
  ): Promise<{ conversationId: string; provider: string }> {
    const projectId = await this.deps.projectIdOf(taskId);
    if (!projectId) throw new Error('Unknown workspace.');
    const accountId = input.account
      ? await this.deps.resolveAccount?.(input.provider, input.account)
      : undefined;
    const existing = await this.deps.taskConversations(taskId);
    const preferences = (await this.deps.appApi.read('conversations.providerSettings.model.value', {
      host: LOCAL_HOST,
      providerId: input.provider,
    })) as { acp?: { options?: Record<string, string | boolean> } } | undefined;
    const options = { ...preferences?.acp?.options, ...input.options };
    const conversationId = randomUUID();
    const prompt = input.prompt?.trim();
    await this.call('conversations.createConversation', {
      id: conversationId,
      projectId,
      taskId,
      provider: input.provider,
      title: input.title?.trim() || `${input.provider} (${existing.length + 1})`,
      type: 'acp',
      ...(accountId && { accountId }),
      ...(Object.keys(options).length > 0 && { options }),
      ...(prompt && { initialQueue: [{ text: prompt }] }),
      initialSize: { cols: 120, rows: 30 },
    });
    await this.call('conversations.acp.startSession', { conversationId, mode: 'fresh' });
    return { conversationId, provider: input.provider };
  }

  async setPinned(taskId: string, pinned: boolean): Promise<{ pinned: boolean }> {
    const projectId = await this.deps.projectIdOf(taskId);
    if (!projectId) throw new Error('Unknown workspace.');
    await this.call('tasks.taskList.setPinned', { taskId, isPinned: pinned }, { projectId });
    return { pinned };
  }

  private async select(
    taskId: string,
    conversationId: string | undefined,
    options: { all?: boolean } = {}
  ): Promise<TaskConversation[]> {
    const acp = (await this.deps.taskConversations(taskId)).filter(isAcp);
    if (conversationId) {
      const match = acp.find((conversation) => conversation.id === conversationId);
      if (!match)
        throw new Error(`Conversation ${conversationId} isn't an agent chat of this workspace.`);
      return [match];
    }
    if (options.all) return acp;
    const latest = acp.at(-1);
    return latest ? [latest] : [];
  }

  /** An app API call whose `{ success: false }` answer becomes an error instead of passing as done. */
  private async call(path: string, input: unknown, key?: unknown): Promise<unknown> {
    const result = (await this.deps.appApi.call(
      path,
      input,
      ...(key === undefined ? [] : [key])
    )) as { success?: boolean; error?: { type?: string; message?: string } } | undefined;
    if (result && typeof result === 'object' && result.success === false) {
      const { type, message } = result.error ?? {};
      const reason = [type, message].filter(Boolean).join(': ') || 'unknown error';
      throw new Error(`${path} failed: ${reason}`);
    }
    return result;
  }

  private async isRunning(conversationId: string): Promise<boolean> {
    try {
      const state = (await this.deps.appApi.read('conversations.acp.session.state', {
        conversationId,
      })) as { lifecycle?: string } | undefined;
      return state?.lifecycle !== undefined && state.lifecycle !== 'closed';
    } catch {
      return false;
    }
  }

  private async settingsOf(conversation: TaskConversation): Promise<ConversationSettings> {
    let config: SessionConfig | undefined;
    try {
      config = (await this.deps.appApi.read('conversations.acp.session.config', {
        conversationId: conversation.id,
      })) as SessionConfig | undefined;
    } catch {
      config = undefined;
    }
    const running = (config?.options?.length ?? 0) > 0;
    return {
      conversationId: conversation.id,
      provider: conversation.provider,
      title: conversation.title,
      running,
      ...(!running && {
        note: 'The chat is not running, so its options are not listed; update_workspace_settings starts it first.',
      }),
      options: (config?.options ?? []).map((option) => ({
        id: option.id,
        name: option.name ?? option.id,
        kind: option.category ?? option.type ?? 'other',
        current: option.currentValue ?? null,
        ...(option.options && {
          values: option.options.map((choice) => ({
            value: choice.value,
            name: choice.name ?? choice.value,
          })),
        }),
      })),
    };
  }
}
