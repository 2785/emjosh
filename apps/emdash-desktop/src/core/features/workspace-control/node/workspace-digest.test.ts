import { describe, expect, it } from 'vitest';
import type { ControlReview, ControlWorkspace } from './workspace-control-service';
import {
  REVIEW_IDLE_AFTER_MS,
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
    const watching = workspace({ pullRequest: pr('merged'), agentStatus: 'background' });
    expect(flagsOf(watching, facts(), NOW)).toEqual([]);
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

  const review = (overrides: Partial<ControlReview> = {}): ControlReview => ({
    provider: 'gitlab',
    repository: 'synctera/payback',
    number: 1329,
    url: 'https://gitlab.com/synctera/payback/-/merge_requests/1329',
    title: 'Fix it',
    state: 'open',
    updatedAt: ago(60_000),
    ...overrides,
  });

  it('reads related reviews: failing checks, all done, and idle open ones', () => {
    const failing = attentionFor(
      workspace({ reviews: { github: [], gitlab: [review({ checks: 'failing' })] } }),
      facts(),
      NOW
    );
    expect(failing).toEqual([
      { flag: 'checks-failing', why: 'checks are failing on synctera/payback!1329' },
    ]);

    const done = attentionFor(
      workspace({
        reviews: {
          github: [review({ provider: 'github', number: 7, state: 'merged' })],
          gitlab: [review({ state: 'closed' })],
        },
      }),
      facts(),
      NOW
    );
    expect(done.map((item) => item.flag)).toEqual(['done-but-open']);

    // One merged and one still open is not done.
    const mixed = flagsOf(
      workspace({
        reviews: { github: [], gitlab: [review({ state: 'merged' }), review({ number: 2 })] },
      }),
      facts(),
      NOW
    );
    expect(mixed).toEqual([]);

    const idle = attentionFor(
      workspace({
        reviews: {
          github: [],
          gitlab: [review({ updatedAt: ago(REVIEW_IDLE_AFTER_MS + 3_600_000) })],
        },
      }),
      facts(),
      NOW
    );
    expect(idle[0]).toMatchObject({ flag: 'review-idle' });
    expect(idle[0]!.why).toContain('synctera/payback!1329');
  });

  it('names GitHub reviews with # and GitLab ones with !', () => {
    const why = attentionFor(
      workspace({
        reviews: {
          github: [review({ provider: 'github', repository: 'a/b', number: 5, checks: 'failing' })],
          gitlab: [review({ checks: 'failing' })],
        },
      }),
      facts(),
      NOW
    )[0]!.why;
    expect(why).toContain('a/b#5');
    expect(why).toContain('synctera/payback!1329');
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
