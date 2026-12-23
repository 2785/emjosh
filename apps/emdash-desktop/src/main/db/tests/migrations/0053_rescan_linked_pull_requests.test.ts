import { readFileSync } from 'node:fs';
import { openFixture } from '@tooling/utils/db';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

/** 0053 clears the linked MRs, which are then rebuilt from chat histories. */
describe('0053 rescan linked pull requests', () => {
  let fixture: Awaited<ReturnType<typeof openFixture>>;

  beforeEach(async () => {
    fixture = await openFixture('pre-0053');
  });

  afterEach(() => {
    fixture?.close();
  });

  it('clears every link without touching the tasks', () => {
    const count = () => fixture.sqlite.prepare(`SELECT COUNT(*) AS n FROM tasks`).get();
    const before = count();
    fixture.sqlite
      .prepare(`UPDATE tasks SET linked_pull_request_urls = '["https://example.com/pull/1"]'`)
      .run();

    fixture.sqlite.exec(
      readFileSync(
        new URL('../../../../../drizzle/0053_rescan_linked_pull_requests.sql', import.meta.url),
        'utf8'
      )
    );

    expect(count()).toEqual(before);
    expect(
      fixture.sqlite
        .prepare(`SELECT COUNT(*) AS n FROM tasks WHERE linked_pull_request_urls IS NOT NULL`)
        .get()
    ).toEqual({ n: 0 });
  });
});
