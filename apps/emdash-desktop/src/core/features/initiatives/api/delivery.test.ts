import { describe, expect, it } from 'vitest';
import { formatInitiativeDelivery, parseInitiativeDelivery } from './delivery';

describe('initiative deliveries', () => {
  it('bundles messages under one recognizable header', () => {
    const text = formatInitiativeDelivery({
      initiativeName: 'Accounts v2',
      entries: [
        { kind: 'done', sender: 'API', fromLead: false, direct: true, body: 'Endpoint shipped.' },
        {
          kind: 'attention',
          sender: 'UI',
          fromLead: false,
          direct: false,
          body: 'Workspace "UI" is waiting for the user to approve something.',
        },
      ],
      quietCount: 3,
    });
    expect(text).toBe(
      '[Initiative "Accounts v2" · 2 updates. From the user\'s other agents in this initiative, ' +
        'and events from the app, delivered by Emjosh.]\n\n' +
        '— Workspace "API" · done · to you\nEndpoint shipped.\n\n' +
        '— Emjosh event · attention\nWorkspace "UI" is waiting for the user to approve something.' +
        '\n\n(3 quiet updates (status events, fyi) since the last delivery are in read_messages ' +
        'and list_workspaces.)'
    );
    expect(parseInitiativeDelivery(text)).toEqual({ initiativeName: 'Accounts v2', count: 2 });
  });

  it('names the sender with its initiative label', () => {
    const text = formatInitiativeDelivery({
      initiativeName: 'X',
      entries: [
        {
          kind: 'done',
          sender: 'Codex parity',
          senderLabel: 'F',
          senderId: 'ws-f',
          fromLead: false,
          direct: true,
          body: 'Done.',
        },
        { kind: 'fyi', sender: 'Lead', fromLead: true, direct: false, body: 'Heads up.' },
      ],
    });
    expect(text).toContain(
      '— Workspace [F](emjosh://workspace/ws-f) "Codex parity" · done · to you\nDone.'
    );
    expect(text).toContain('— Workspace "Lead" (lead) · fyi\nHeads up.');
  });

  it('labels a message without a kind by its sender only', () => {
    const text = formatInitiativeDelivery({
      initiativeName: 'X',
      entries: [{ kind: 'message', sender: 'API', fromLead: false, direct: true, body: 'Done.' }],
    });
    expect(text).toContain('— Workspace "API" · to you\nDone.');
  });

  it('recognizes one-message deliveries from before bundling', () => {
    expect(
      parseInitiativeDelivery('[Initiative "X" message from workspace "A". It comes from…]\n\nhi')
    ).toEqual({ initiativeName: 'X', count: 1 });
    expect(
      parseInitiativeDelivery('[Initiative "X" event, delivered to you as its lead.]\n\nA done')
    ).toEqual({ initiativeName: 'X', count: 1 });
  });

  it('ignores what the user typed', () => {
    expect(parseInitiativeDelivery('Initiative "X" · 2 updates')).toBeNull();
    expect(parseInitiativeDelivery('please check [Initiative "X" · 2 updates]')).toBeNull();
  });
});
