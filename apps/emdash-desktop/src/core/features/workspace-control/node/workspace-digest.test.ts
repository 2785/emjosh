import { describe, expect, it } from 'vitest';
import type { ControlWorkspace } from './workspace-control-service';
import {
  STALE_AFTER_MS,
  STUCK_AFTER_MS,
  attentionFor,
  buildDigest,
  endOfMessage,
  type DigestFacts,
} from './workspace-digest';

const NOW = Date.parse('2026-12-02T12:00:00Z');
const ago = (ms: number) => new Date(NOW - ms).toISOString();

const workspace = (overrides: Partial<ControlWorkspace> = {}): ControlWorkspace => ({
  id: 'w',
  name: 'W',
  projectId: 'p',
  projectName: 'proj',
  branch: 'b',
  archived: false,
  agentStatus: 'idle',
  lastActivityAt: ago(60_000),
  initiativeId: null,
  pullRequest: null,
  ...overrides,
});

const facts = (overrides: Partial<DigestFacts> = {}): DigestFacts => ({
  unread: false,
  sessions: [],
  ...overrides,
});

const session = (overrides = {}) => ({
  generating: false,
  pendingPermissions: 0,
  turnErrored: false,
  queuedPrompts: 0,
  ...overrides,
});

const flagsOf = (...args: Parameters<typeof attentionFor>) =>
  attentionFor(...args).map((entry) => entry.flag);

describe('attentionFor', () => {
  it('has nothing to say about a quiet, recent workspace', () => {
    expect(flagsOf(workspace(), facts(), NOW)).toEqual([]);
  });

  it('calls a fresh approval wait waiting, and an old one stuck', () => {
    const waiting = facts({ sessions: [session({ pendingPermissions: 2 })] });
    expect(attentionFor(workspace(), waiting, NOW)).toEqual([
      { flag: 'waiting-for-approval', why: 'waiting for approval of 2 requests' },
    ]);
    const stuck = attentionFor(
      workspace({ lastActivityAt: ago(STUCK_AFTER_MS + 60_000) }),
      facts({ sessions: [session({ pendingPermissions: 1 })] }),
      NOW
    );
    expect(stuck[0]).toMatchObject({ flag: 'stuck' });
    expect(stuck[0]!.why).toContain('11 min');
  });

  it('flags an errored turn and a finished-but-unread result', () => {
    expect(
      flagsOf(workspace(), facts({ sessions: [session({ turnErrored: true })] }), NOW)
    ).toEqual(['errored']);
    expect(flagsOf(workspace({ agentStatus: 'completed' }), facts({ unread: true }), NOW)).toEqual([
      'unread-result',
    ]);
    expect(flagsOf(workspace({ agentStatus: 'working' }), facts({ unread: true }), NOW)).toEqual(
      []
    );
  });

  it('flags an open workspace whose pull request is merged or closed', () => {
    const pr = (state: 'open' | 'merged' | 'closed') => ({
      url: 'u',
      title: 't',
      state,
    });
    expect(flagsOf(workspace({ pullRequest: pr('merged') }), facts(), NOW)).toEqual([
      'done-but-open',
    ]);
    expect(flagsOf(workspace({ pullRequest: pr('open') }), facts(), NOW)).toEqual([]);
    expect(flagsOf(workspace({ pullRequest: pr('merged'), archived: true }), facts(), NOW)).toEqual(
      []
    );
  });

  it('flags stale unfinished work, but not working, done or archived workspaces', () => {
    const old = ago(STALE_AFTER_MS + 3_600_000);
    expect(flagsOf(workspace({ lastActivityAt: old }), facts(), NOW)).toEqual(['stale']);
    expect(
      flagsOf(workspace({ lastActivityAt: old, agentStatus: 'working' }), facts(), NOW)
    ).toEqual([]);
    expect(flagsOf(workspace({ lastActivityAt: old, markedDone: true }), facts(), NOW)).toEqual([]);
    expect(flagsOf(workspace({ lastActivityAt: old, archived: true }), facts(), NOW)).toEqual([]);
  });

  it('reads the listing’s "YYYY-MM-DD HH:MM:SS" timestamps as UTC', () => {
    const iso = new Date(NOW - STALE_AFTER_MS - 3_600_000).toISOString();
    const plain = iso.slice(0, 19).replace('T', ' ');
    expect(flagsOf(workspace({ lastActivityAt: plain }), facts(), NOW)).toEqual(['stale']);
  });

  it('orders several reasons most pressing first', () => {
    const entry = attentionFor(
      workspace({
        agentStatus: 'completed',
        pullRequest: { url: 'u', title: 't', state: 'merged' },
      }),
      facts({ unread: true, sessions: [session({ turnErrored: true })] }),
      NOW
    );
    expect(entry.map((item) => item.flag)).toEqual(['errored', 'unread-result', 'done-but-open']);
  });
});

describe('buildDigest', () => {
  it('puts what needs attention first, then working, then idle, newest first within each', () => {
    const list = [
      workspace({ id: 'idle-old', lastActivityAt: ago(5_000_000) }),
      workspace({ id: 'idle-new', lastActivityAt: ago(1_000_000) }),
      workspace({ id: 'working', agentStatus: 'working' }),
      workspace({ id: 'unread', agentStatus: 'completed' }),
      workspace({ id: 'errored' }),
    ];
    const digest = buildDigest(
      list,
      {
        unread: facts({ unread: true }),
        errored: facts({ sessions: [session({ turnErrored: true })] }),
      },
      NOW
    );
    expect(digest.map((entry) => entry.id)).toEqual([
      'errored',
      'unread',
      'working',
      'idle-new',
      'idle-old',
    ]);
  });

  it('carries the last report along', () => {
    const [entry] = buildDigest([workspace()], { w: facts({ lastMessage: 'All done.' }) }, NOW);
    expect(entry).toMatchObject({ id: 'w', lastMessage: 'All done.', attention: [] });
  });
});

describe('endOfMessage', () => {
  it('keeps short messages whole and cuts long ones at a word, with an ellipsis', () => {
    expect(endOfMessage('  short  ')).toBe('short');
    const long = `${'word '.repeat(300)}final words here`;
    const cut = endOfMessage(long, 40);
    expect(cut.startsWith('…')).toBe(true);
    expect(cut.endsWith('final words here')).toBe(true);
    expect(cut.length).toBeLessThanOrEqual(41);
  });
});
