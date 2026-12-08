import { deferred } from '@emdash/shared/testing';
import { peek } from '@emdash/wire/state';
import { describe, expect, it, vi } from 'vitest';
import { makeAcpHarness, makeStartInput } from '#runtimes/acp/node/acp-test-support';
import { AcpRuntime } from './runtime';

const CONVERSATION = 'conv-returned';

const returnedTexts = (rt: AcpRuntime) =>
  peek(rt.sessionLiveModels(CONVERSATION)!.states.state)?.returnedPrompts?.map(
    (prompt) => prompt.text
  ) ?? [];

async function working() {
  const h = makeAcpHarness({ lifecycle: { activationDrainTimeoutMs: 1000 } });
  const turn = deferred<{ stopReason: 'end_turn' }>();
  h.agent.prompt.mockImplementationOnce(async () => turn.promise);
  const rt = new AcpRuntime(h.deps);
  await rt.startSession(makeStartInput({ conversationId: CONVERSATION }), 'resume');
  const first = rt.sendPrompt(CONVERSATION, { text: 'first' });
  await vi.waitFor(() => expect(h.agent.prompt).toHaveBeenCalledTimes(1));
  return { h, rt, turn, first };
}

describe('queued prompts when the agent exits', () => {
  it('returns the prompts the agent never got, held until the composer takes them', async () => {
    const { h, rt, turn, first } = await working();
    await rt.sendPrompt(CONVERSATION, { text: 'queued one' });

    h.agent.closeConnection();
    turn.reject(new Error('ACP connection closed'));
    await first;
    h.lastChild.emitExit(1);
    await vi.waitFor(() => expect(returnedTexts(rt)).toEqual(['queued one']));
    expect(h.agent.prompt).toHaveBeenCalledTimes(1);

    const [returned] = peek(rt.sessionLiveModels(CONVERSATION)!.states.state)!.returnedPrompts!;
    rt.deleteQueuedPrompt(CONVERSATION, returned!.id);
    expect(returnedTexts(rt)).toEqual([]);
  });

  it('keeps returned prompts across a reload of the renderer', async () => {
    const { h, rt, turn, first } = await working();
    await rt.sendPrompt(CONVERSATION, { text: 'queued one' });
    h.agent.closeConnection();
    turn.reject(new Error('ACP connection closed'));
    await first;
    h.lastChild.emitExit(1);
    await vi.waitFor(() => expect(returnedTexts(rt)).toEqual(['queued one']));

    expect(rt.getSessionState(CONVERSATION).returnedPrompts?.map((p) => p.text)).toEqual([
      'queued one',
    ]);
  });

  it('does not return a prompt the agent has started answering', async () => {
    const { h, rt, turn, first } = await working();
    turn.resolve({ stopReason: 'end_turn' });
    await first;
    const handed = deferred<{ stopReason: 'end_turn' }>();
    h.agent.prompt.mockImplementationOnce(async () => handed.promise);
    await rt.sendPrompt(CONVERSATION, { text: 'second' });
    await vi.waitFor(() => expect(h.agent.prompt).toHaveBeenCalledTimes(2));
    await h.client().sessionUpdate({
      sessionId: 'session-1',
      update: {
        sessionUpdate: 'agent_message_chunk',
        content: { type: 'text', text: 'on it' },
      },
    } as never);

    h.agent.closeConnection();
    handed.reject(new Error('ACP connection closed'));
    h.lastChild.emitExit(1);
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(returnedTexts(rt)).toEqual([]);
  });
});
