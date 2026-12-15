import { beforeEach, describe, expect, it, vi } from 'vitest';

const { annotate, getLive, emit } = vi.hoisted(() => ({
  annotate: vi.fn(),
  getLive: vi.fn(),
  emit: vi.fn(),
}));
vi.mock('@core/features/conversations/api/node/registry', () => ({
  createConversationRegistry: () => ({ annotate, getLive }),
}));
vi.mock('@core/features/conversations/api/node', () => ({ conversationWireEvents: { emit } }));

import { markConversationSeen } from './markConversationSeen';

describe('markConversationSeen', () => {
  beforeEach(() => {
    annotate.mockReset();
    getLive.mockReset();
    emit.mockReset();
  });

  it('records it as seen and tells every window, so none keeps showing it unseen', async () => {
    getLive.mockReturnValue({ taskId: 't1', projectId: 'p1' });
    await markConversationSeen({} as never, 'c1');
    expect(annotate).toHaveBeenCalledWith('c1', { agentStatusSeen: 1 });
    expect(emit).toHaveBeenCalledWith(undefined, {
      type: 'seen',
      conversationId: 'c1',
      taskId: 't1',
      projectId: 'p1',
    });
  });

  it('has no window to tell for a conversation that belongs to no task', async () => {
    getLive.mockReturnValue({ taskId: null, projectId: null });
    await markConversationSeen({} as never, 'c2');
    expect(annotate).toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });
});
