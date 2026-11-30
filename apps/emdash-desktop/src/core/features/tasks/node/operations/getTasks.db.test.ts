import { openFixture } from '@tooling/utils/db';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { conversationRegistryTable as conversations } from '@core/features/conversations/api/node/registry/conversation-registry';
import { automationRuns, tasks } from '@core/services/app-db/node/schema';
import { getTasks } from './getTasks';

describe('getTasks', () => {
  let fixture: Awaited<ReturnType<typeof openFixture>>;

  beforeEach(async () => {
    fixture = await openFixture('empty');
    fixture.sqlite
      .prepare(
        `INSERT INTO projects (id, name, created_at, updated_at)
         VALUES ('project-1', 'Project', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`
      )
      .run();
  });

  afterEach(() => {
    fixture.close();
  });

  it('loads tasks from the database', async () => {
    fixture.sqlite
      .prepare(
        `INSERT INTO tasks (
           id,
           project_id,
           name,
           status,
           created_at,
           updated_at,
           status_changed_at
         )
         VALUES (
           'task-1',
           'project-1',
           'My Task',
           'in_progress',
           CURRENT_TIMESTAMP,
           CURRENT_TIMESTAMP,
           CURRENT_TIMESTAMP
         )`
      )
      .run();

    const rows = await getTasks(fixture.db, 'project-1');

    expect(rows).toHaveLength(1);
    expect(rows[0]!.name).toBe('My Task');
    expect(rows[0]!.id).toBe('task-1');
    expect(rows[0]!.automationRunMeta).toBeUndefined();
  });

  it("lists the agent accounts a task's chats run under, once each, and none for default logins", async () => {
    for (const id of ['task-1', 'task-2']) {
      await fixture.db.insert(tasks).values({
        id,
        projectId: 'project-1',
        name: id,
        status: 'in_progress',
      });
    }
    const chat = (id: string, taskId: string, provider: string, accountId?: string) =>
      fixture.db.insert(conversations).values({
        id,
        projectId: 'project-1',
        taskId,
        title: id,
        provider,
        type: 'acp',
        config: { version: '1', type: 'acp', ...(accountId && { accountId }) },
      });
    await chat('c1', 'task-1', 'claude', 'work');
    await chat('c2', 'task-1', 'claude', 'work');
    await chat('c3', 'task-1', 'claude');
    await chat('c4', 'task-1', 'codex', 'me');
    await chat('c5', 'task-2', 'claude');

    const byId = new Map((await getTasks(fixture.db, 'project-1')).map((task) => [task.id, task]));

    expect(byId.get('task-1')?.accounts).toEqual({ claude: ['work'], codex: ['me'] });
    expect(byId.get('task-2')?.accounts).toBeUndefined();
  });

  it('joins projected automation run metadata onto automation tasks', async () => {
    await fixture.db.insert(automationRuns).values({
      id: 'run-1',
      automationId: 'automation-1',
      automationName: 'Review changes',
      status: 'done',
      scheduledAt: 100,
      startedAt: 110,
      finishedAt: 120,
      seq: 4,
    });
    await fixture.db.insert(tasks).values({
      id: 'task-1',
      projectId: 'project-1',
      name: 'Automation task',
      status: 'in_progress',
      type: 'automation-run',
      automationRunId: 'run-1',
    });

    const rows = await getTasks(fixture.db, 'project-1');

    expect(rows).toHaveLength(1);
    expect(rows[0]?.automationRunMeta).toEqual({
      automationName: 'Review changes',
      status: 'done',
      scheduledAt: 100,
      startedAt: 110,
      finishedAt: 120,
    });
  });
});
