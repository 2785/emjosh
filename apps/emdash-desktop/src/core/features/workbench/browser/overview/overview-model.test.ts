import { describe, expect, it } from 'vitest';
import {
  attentionOf,
  buildOverview,
  type OverviewEntry,
  type OverviewPullRequest,
} from './overview-model';

const pr = (over: Partial<OverviewPullRequest> = {}): OverviewPullRequest => ({
  url: 'https://example.test/pr/1',
  identifier: '#1',
  createdAt: '2026-01-01',
  status: 'open',
  isDraft: false,
  checkSummary: 'PENDING',
  reviewDecision: null,
  mergeableStatus: 'MERGEABLE',
  ...over,
});

const entry = (id: string, over: Partial<OverviewEntry> = {}): OverviewEntry => ({
  taskId: id,
  projectId: 'p',
  projectName: 'api',
  computer: null,
  name: id,
  status: null,
  lastActivityAt: '2026-12-01T00:00:00Z',
  initiativeId: undefined,
  done: false,
  prs: [],
  lines: undefined,
  ...over,
});

describe('attention', () => {
  it('names what an agent and its pull requests need, most pressing first', () => {
    const kinds = attentionOf(
      entry('a', {
        status: 'awaiting-input',
        prs: [pr({ checkSummary: 'FAILURE', mergeableStatus: 'CONFLICTING' })],
      })
    ).map((a) => a.kind);
    expect(kinds).toEqual(['waiting', 'conflicts', 'checks-failing']);
  });

  it('flags a green, approved pull request as ready to merge', () => {
    expect(
      attentionOf(
        entry('a', { prs: [pr({ checkSummary: 'SUCCESS', reviewDecision: 'APPROVED' })] })
      )
    ).toMatchObject([{ kind: 'ready', tone: 'green' }]);
    expect(
      attentionOf(
        entry('a', {
          prs: [pr({ checkSummary: 'SUCCESS', reviewDecision: 'APPROVED', isDraft: true })],
        })
      )
    ).toEqual([]);
  });

  it('flags finished review work left open, unless the workspace is marked done', () => {
    const merged = [pr({ status: 'merged' })];
    expect(attentionOf(entry('a', { prs: merged })).map((a) => a.kind)).toEqual(['review-done']);
    expect(attentionOf(entry('a', { prs: merged, done: true }))).toEqual([]);
    const parkedPrs = merged.map((request) => request.url);
    expect(attentionOf(entry('a', { prs: merged, parkedPrs }))).toEqual([]);
    expect(attentionOf(entry('a', { prs: merged, status: 'background' }))).toEqual([]);
    const later = pr({ status: 'merged', url: 'https://example.test/pr/2' });
    expect(attentionOf(entry('a', { prs: [...merged, later], parkedPrs }))).toHaveLength(1);
  });

  it('has nothing to say about a quiet workspace', () => {
    expect(attentionOf(entry('a'))).toEqual([]);
    expect(attentionOf(entry('a', { status: 'working' }))).toEqual([]);
  });
});

describe('overview columns', () => {
  const initiatives = [{ id: 'i1', name: 'Big', leadTaskId: 'lead' }];

  it('groups what needs you by its most pressing need, across initiatives', () => {
    const { needsYou } = buildOverview(
      [
        entry('quiet'),
        entry('failing', { initiativeId: 'i1', prs: [pr({ checkSummary: 'FAILURE' })] }),
        entry('waiting', { status: 'awaiting-input' }),
        entry('ready', { prs: [pr({ checkSummary: 'SUCCESS', reviewDecision: 'APPROVED' })] }),
      ],
      initiatives
    );
    expect(
      needsYou.map((group) => [group.attention.kind, group.cards.map((c) => c.entry.taskId)])
    ).toEqual([
      ['waiting', ['waiting']],
      ['checks-failing', ['failing']],
      ['ready', ['ready']],
    ]);
  });

  it('puts workspaces with the same need under one heading, newest first', () => {
    const { needsYou } = buildOverview(
      [
        entry('old', { status: 'completed', lastActivityAt: '2026-11-01T00:00:00Z' }),
        entry('new', { status: 'completed', lastActivityAt: '2026-12-02T00:00:00Z' }),
      ],
      []
    );
    expect(needsYou).toHaveLength(1);
    expect(needsYou[0]!.cards.map((c) => c.entry.taskId)).toEqual(['new', 'old']);
  });

  it('groups initiative members under their initiative, lead first, and the rest as standalone', () => {
    const { initiatives: groups, standalone } = buildOverview(
      [
        entry('m1', { initiativeId: 'i1', lastActivityAt: '2026-12-03T00:00:00Z' }),
        entry('lead', { initiativeId: 'i1', lastActivityAt: '2026-12-01T00:00:00Z' }),
        entry('gone', { initiativeId: 'not-listed' }),
        entry('solo-old', { lastActivityAt: '2026-11-01T00:00:00Z' }),
        entry('solo-working', { status: 'working', lastActivityAt: '2026-11-02T00:00:00Z' }),
      ],
      initiatives
    );
    expect(groups).toHaveLength(1);
    expect(groups[0]!.cards.map((card) => card.entry.taskId)).toEqual(['lead', 'm1']);
    expect(standalone.map((card) => card.entry.taskId)).toEqual([
      'solo-working',
      'gone',
      'solo-old',
    ]);
  });
});
