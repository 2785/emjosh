import type { PullRequest } from '@emdash/plugins/pull-requests/schemas';

export type PrStateInput = Pick<
  PullRequest,
  'status' | 'isDraft' | 'mergeableStatus' | 'checkSummary' | 'reviewDecision'
>;

export type PrState = {
  label: string;
  /** Set when an open request is stuck on something, to colour its icon. */
  problem?: 'error' | 'warning';
};

/** Where a pull request stands, in the one word that matters most. */
export function prState(pr: PrStateInput): PrState {
  if (pr.status === 'merged') return { label: 'Merged' };
  if (pr.status === 'closed') return { label: 'Closed' };
  if (pr.isDraft) return { label: 'Draft' };
  if (pr.mergeableStatus === 'CONFLICTING') return { label: 'Conflicts', problem: 'error' };
  if (pr.checkSummary === 'FAILURE' || pr.checkSummary === 'ERROR') {
    return { label: 'Checks failing', problem: 'error' };
  }
  if (pr.reviewDecision === 'CHANGES_REQUESTED') {
    return { label: 'Changes requested', problem: 'warning' };
  }
  if (pr.checkSummary === 'PENDING') return { label: 'Checks running', problem: 'warning' };
  if (pr.reviewDecision === 'APPROVED') return { label: 'Approved' };
  return { label: 'Open' };
}

/** `mainapi!12` for a GitLab merge request, `emjosh#12` for a pull request. */
export function prName(pr: Pick<PullRequest, 'url' | 'identifier'>): string {
  const gitlab = pr.url.includes('/merge_requests/');
  const repository = pr.url.split(gitlab ? '/-/merge_requests/' : '/pull/')[0]!;
  const number = pr.identifier?.replace(/^[#!]/, '') ?? '';
  return `${repository.slice(repository.lastIndexOf('/') + 1)}${gitlab ? '!' : '#'}${number}`;
}

/**
 * The requests worth an icon where there's only room for a few: every open one, otherwise just
 * the newest merged (or, with none merged, closed) one.
 */
export function prsToShow<T extends Pick<PullRequest, 'status' | 'createdAt'>>(
  pullRequests: readonly T[]
): T[] {
  const open = pullRequests.filter((pr) => pr.status === 'open');
  if (open.length > 0) return open;
  const newestFirst = [...pullRequests].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const shown = newestFirst.find((pr) => pr.status === 'merged') ?? newestFirst[0];
  return shown ? [shown] : [];
}
