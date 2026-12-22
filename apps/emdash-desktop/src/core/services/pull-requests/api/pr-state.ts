import type { PullRequest } from '@emdash/plugins/pull-requests/schemas';

export type PrStateInput = Pick<
  PullRequest,
  'status' | 'isDraft' | 'mergeableStatus' | 'checkSummary' | 'reviewDecision'
>;

export type PrState = {
  label: string;
  tone: 'merged' | 'error' | 'warning' | 'success' | 'muted';
};

/** Where a pull request stands, in the one word that matters most. */
export function prState(pr: PrStateInput): PrState {
  if (pr.status === 'merged') return { label: 'Merged', tone: 'merged' };
  if (pr.status === 'closed') return { label: 'Closed', tone: 'muted' };
  if (pr.isDraft) return { label: 'Draft', tone: 'muted' };
  if (pr.mergeableStatus === 'CONFLICTING') return { label: 'Conflicts', tone: 'error' };
  if (pr.checkSummary === 'FAILURE' || pr.checkSummary === 'ERROR') {
    return { label: 'Checks failing', tone: 'error' };
  }
  if (pr.reviewDecision === 'CHANGES_REQUESTED') {
    return { label: 'Changes requested', tone: 'warning' };
  }
  if (pr.checkSummary === 'PENDING') return { label: 'Checks running', tone: 'warning' };
  if (pr.reviewDecision === 'APPROVED') return { label: 'Approved', tone: 'success' };
  return { label: 'Open', tone: 'success' };
}

/** `!12` for a GitLab merge request, `#12` for a pull request. */
export function prReference(pr: Pick<PullRequest, 'url' | 'identifier'>): string {
  const number = pr.identifier?.replace(/^[#!]/, '');
  if (!number) return 'PR';
  return `${pr.url.includes('/merge_requests/') ? '!' : '#'}${number}`;
}
