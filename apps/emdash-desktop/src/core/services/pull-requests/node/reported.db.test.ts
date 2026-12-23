import { createScope, type Scope } from '@emdash/shared/concurrency';
import { createStubLogger } from '@emdash/shared/testing';
import { afterEach, describe, expect, it } from 'vitest';
import type { ReportedPullRequest } from '../api/schemas';
import { PullRequestService } from './pull-request-service';
import { PullRequestStore, pullRequestSqliteStore } from './store';

const repositoryUrl = 'https://gitlab.com/acme/api';
const url = `${repositoryUrl}/-/merge_requests/12`;
const scopes: Scope[] = [];
afterEach(async () => {
  for (const scope of scopes.splice(0)) await scope.dispose();
});

async function harness() {
  const scope = createScope();
  scopes.push(scope);
  const handle = await pullRequestSqliteStore.openTemp();
  scope.add(() => handle.close());
  const store = new PullRequestStore(handle);
  const service = new PullRequestService({
    store,
    githubAuth: {} as never,
    scope,
    logger: createStubLogger().logger,
    engine: {} as never,
  });
  return { store, service };
}

const reported = (
  at: string,
  state: Partial<ReportedPullRequest['state']> = {}
): ReportedPullRequest => ({
  url,
  at,
  state: {
    status: 'open',
    draft: false,
    title: 'Add a thing',
    sourceBranch: 'feat/x',
    targetBranch: 'main',
    author: null,
    checks: 'failing',
    review: 'approved',
    conflicts: true,
    ...state,
  },
});

describe('applyReported', () => {
  it('stores a request it has never fetched, findable by its branch', async () => {
    const { store, service } = await harness();

    expect(service.applyReported(reported('2026-01-02T00:00:00Z')).success).toBe(true);

    expect(store.getPullRequestsForBranch(repositoryUrl, 'feat/x')).toMatchObject([
      {
        url,
        identifier: '!12',
        status: 'open',
        checkSummary: 'FAILURE',
        reviewDecision: 'APPROVED',
        mergeableStatus: 'CONFLICTING',
      },
    ]);
  });

  it('takes newer state and ignores older', async () => {
    const { store, service } = await harness();
    service.applyReported(reported('2026-01-02T00:00:00Z'));

    service.applyReported(reported('2026-01-03T00:00:00Z', { status: 'merged', checks: null }));
    service.applyReported(reported('2026-01-01T00:00:00Z'));

    expect(store.getPullRequestByUrl(url)).toMatchObject({ status: 'merged', checkSummary: null });
  });
});
