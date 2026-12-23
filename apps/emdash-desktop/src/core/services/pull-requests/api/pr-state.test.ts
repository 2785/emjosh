import { describe, expect, it } from 'vitest';
import { prName, prState, prsToShow, type PrStateInput } from './pr-state';

const pr = (over: Partial<PrStateInput> = {}): PrStateInput => ({
  status: 'open',
  isDraft: false,
  mergeableStatus: null,
  checkSummary: null,
  reviewDecision: null,
  ...over,
});

describe('prState', () => {
  it('reports the most pressing thing about an open request', () => {
    expect(prState(pr({ checkSummary: 'FAILURE', reviewDecision: 'APPROVED' })).label).toBe(
      'Checks failing'
    );
    expect(prState(pr({ mergeableStatus: 'CONFLICTING', checkSummary: 'FAILURE' })).label).toBe(
      'Conflicts'
    );
    expect(prState(pr({ reviewDecision: 'APPROVED', checkSummary: 'PENDING' })).label).toBe(
      'Checks running'
    );
    expect(prState(pr({ isDraft: true, checkSummary: 'FAILURE' })).label).toBe('Draft');
  });

  it('ignores checks and drafts once merged or closed', () => {
    expect(prState(pr({ status: 'merged', checkSummary: 'FAILURE' })).label).toBe('Merged');
    expect(prState(pr({ status: 'closed', isDraft: true })).label).toBe('Closed');
  });
});

describe('prName', () => {
  it('names the repository and number the way the forge writes them', () => {
    expect(
      prName({ url: 'https://gitlab.com/g/sub/mainapi/-/merge_requests/12', identifier: '!12' })
    ).toBe('mainapi!12');
    expect(prName({ url: 'https://github.com/o/emjosh/pull/7', identifier: '#7' })).toBe(
      'emjosh#7'
    );
  });
});

describe('prsToShow', () => {
  const make = (status: 'open' | 'merged' | 'closed', day: number) => ({
    status,
    createdAt: `2026-01-0${day}`,
  });

  it('shows every open request and hides finished ones', () => {
    const prs = [make('merged', 1), make('open', 2), make('closed', 3), make('open', 4)];
    expect(prsToShow(prs)).toEqual([prs[1], prs[3]]);
  });

  it('shows only the newest merged one once nothing is open, over a newer closed one', () => {
    const prs = [make('merged', 1), make('merged', 2), make('closed', 3)];
    expect(prsToShow(prs)).toEqual([prs[1]]);
    expect(prsToShow([make('closed', 1)])).toEqual([make('closed', 1)]);
    expect(prsToShow([])).toEqual([]);
  });
});
