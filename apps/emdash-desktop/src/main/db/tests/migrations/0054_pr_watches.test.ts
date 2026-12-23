import { openFixture } from '@tooling/utils/db';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

/** 0054 adds request watches. Additive: existing tasks watch nothing. */
describe('0054 pr watches', () => {
  let fixture: Awaited<ReturnType<typeof openFixture>>;

  beforeEach(async () => {
    fixture = await openFixture('pre-0054');
  });

  afterEach(() => {
    fixture?.close();
  });

  it('leaves existing tasks watching nothing', () => {
    const rows = fixture.sqlite.prepare(`SELECT pr_watches FROM tasks`).all() as {
      pr_watches: string | null;
    }[];
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((row) => row.pr_watches === null)).toBe(true);
  });
});
