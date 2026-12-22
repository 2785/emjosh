import { openFixture } from '@tooling/utils/db';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

/** 0052 adds the MRs a task's agent opened. Additive: existing tasks have none. */
describe('0052 linked pull requests', () => {
  let fixture: Awaited<ReturnType<typeof openFixture>>;

  beforeEach(async () => {
    fixture = await openFixture('pre-0052');
  });

  afterEach(() => {
    fixture?.close();
  });

  it('leaves existing tasks without linked pull requests', () => {
    const rows = fixture.sqlite.prepare(`SELECT linked_pull_request_urls FROM tasks`).all() as {
      linked_pull_request_urls: string | null;
    }[];
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((row) => row.linked_pull_request_urls === null)).toBe(true);
  });
});
