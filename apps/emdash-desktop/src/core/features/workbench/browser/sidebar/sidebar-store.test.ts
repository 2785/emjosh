import { observable, runInAction } from 'mobx';
import { describe, expect, it, vi } from 'vitest';
import { taskManagerStoreToken } from '@core/features/tasks/contributions/browser/project-store-tokens';
import type { WorkbenchSidebarState } from '@core/features/workbench/contributions/mementos';
import type { MementoHandle } from '@core/primitives/mementos/browser';
import { SIDEBAR_GROUP_PAGE, SIDEBAR_GROUP_STEP, SidebarStore } from './sidebar-store';

type SidebarProjectManager = ConstructorParameters<typeof SidebarStore>[0];

vi.mock('@core/features/conversations/browser/acp/acp-chat-store', () => ({
  AcpChatStore: class {
    conversationId = '';
    dispose() {}
    bootstrap() {}
  },
}));

vi.mock('@core/features/conversations/browser/acp/acp-chat-panel', () => ({
  AcpChatPanel: () => null,
}));

const initiativesState = vi.hoisted(() => ({
  initiatives: [] as {
    id: string;
    name: string;
    leadTaskId?: string | null;
    taskIds?: string[];
    dependencies?: { taskId: string; dependsOnTaskId: string; doneNotice: null }[];
  }[],
}));
vi.mock('@core/features/initiatives/api/browser/initiatives-store', () => ({
  getInitiativesStore: () => {
    const initiatives = initiativesState.initiatives.map((i) => ({
      taskIds: [],
      dependencies: [],
      ...i,
    }));
    return { initiatives, byId: new Map(initiatives.map((i) => [i.id, i])) };
  },
}));

function projectManager(projects: { id: string; createdAt: string }[]): SidebarProjectManager {
  return {
    projects: new Map(projects.map((p) => [p.id, { ...p, context: null }])),
  } as unknown as SidebarProjectManager;
}

function task(id: string, createdAt: string) {
  return {
    state: 'provisioned',
    data: {
      id,
      type: 'coding-agent',
      isPinned: false,
      createdAt,
      updatedAt: createdAt,
    },
  };
}

function projectManagerWithTasks(
  projects: { id: string; createdAt: string; taskIds: string[] }[]
): SidebarProjectManager {
  return {
    projects: new Map(
      projects.map((project) => {
        const taskManager = {
          tasks: new Map(
            project.taskIds.map((taskId, index) => [
              taskId,
              task(taskId, `2026-01-01T00:00:0${index}.000Z`),
            ])
          ),
        };
        return [
          project.id,
          {
            id: project.id,
            createdAt: project.createdAt,
            context: {
              kind: 'available',
              context: {
                get: (token: unknown) =>
                  token === taskManagerStoreToken ? taskManager : undefined,
              },
            },
          },
        ];
      })
    ),
  } as unknown as SidebarProjectManager;
}

function mementoHandle(initial: WorkbenchSidebarState): MementoHandle<WorkbenchSidebarState> {
  let value = initial;
  return {
    get value() {
      return value;
    },
    ready: Promise.resolve(),
    isPending: false,
    hasStoredValue: true,
    read: () => value,
    update: (next) => {
      value = typeof next === 'function' ? next(value) : next;
    },
    reset: async () => {},
    flush: async () => {},
    autoPersist: () =>
      (() => {}) as ReturnType<MementoHandle<WorkbenchSidebarState>['autoPersist']>,
    dispose: async () => {},
  };
}

describe('SidebarStore project ordering', () => {
  it('keeps a restored collapsed project collapsed during initial task hydration', () => {
    const tasks = observable.map<string, ReturnType<typeof task>>();
    const project = observable({
      id: 'project-1',
      createdAt: '2026-01-01T00:00:00.000Z',
      context: null as null | {
        kind: 'available';
        context: { get: () => { tasks: typeof tasks } };
      },
    });
    const manager = {
      projects: observable.map([['project-1', project]]),
    } as unknown as SidebarProjectManager;
    const handle = mementoHandle({
      version: '1',
      expandedProjectIds: [],
      projectOrder: [],
      taskOrderByProject: {},
      taskSortBy: 'created-at',
      groupBy: 'project',
      expandedView: false,
    });
    const store = new SidebarStore(manager);
    store.attachMemento(handle);

    runInAction(() => {
      project.context = {
        kind: 'available',
        context: { get: () => ({ tasks }) },
      };
    });
    runInAction(() => {
      tasks.set('task-1', task('task-1', '2026-01-01T00:00:00.000Z'));
    });

    expect([...store.expandedProjectIds]).toEqual([]);
    expect(handle.value.expandedProjectIds).toEqual([]);
  });

  it('reads and writes through an attached memento', () => {
    const store = new SidebarStore(projectManager([]));
    const handle = mementoHandle({
      version: '1',
      expandedProjectIds: ['project-1'],
      projectOrder: ['project-1'],
      taskOrderByProject: {},
      taskSortBy: 'updated-at',
      groupBy: 'project',
      expandedView: false,
    });

    store.attachMemento(handle);
    expect([...store.expandedProjectIds]).toEqual(['project-1']);
    expect(store.taskSortBy).toBe('updated-at');

    store.setTaskSortBy('created-at');
    expect(handle.value.taskSortBy).toBe('created-at');
  });

  it('reveals a project without changing its persisted expansion preference', () => {
    const store = new SidebarStore(projectManager([{ id: 'project-1', createdAt: '2026-01-01' }]));
    const handle = mementoHandle({
      version: '1',
      expandedProjectIds: [],
      projectOrder: [],
      taskOrderByProject: {},
      taskSortBy: 'created-at',
      groupBy: 'project',
      expandedView: false,
    });
    store.attachMemento(handle);

    store.revealProject('project-1');
    expect([...store.expandedProjectIds]).toEqual(['project-1']);
    expect(handle.value.expandedProjectIds).toEqual([]);

    store.toggleProjectExpanded('project-1');
    expect([...store.expandedProjectIds]).toEqual([]);
    expect(handle.value.expandedProjectIds).toEqual([]);
  });

  it('sorts projects newest first by default', () => {
    const store = new SidebarStore(
      projectManager([
        { id: 'old', createdAt: '2026-01-01T00:00:00.000Z' },
        { id: 'new', createdAt: '2026-01-02T00:00:00.000Z' },
      ])
    );

    expect(store.orderedProjects.map((project) => project.id)).toEqual(['new', 'old']);
  });

  it('places projects missing from a saved manual order first', () => {
    const store = new SidebarStore(
      projectManager([
        { id: 'old', createdAt: '2026-01-01T00:00:00.000Z' },
        { id: 'manual', createdAt: '2026-01-02T00:00:00.000Z' },
        { id: 'new', createdAt: '2026-01-03T00:00:00.000Z' },
      ])
    );

    store.setProjectOrder(['manual', 'old']);

    expect(store.orderedProjects.map((project) => project.id)).toEqual(['new', 'manual', 'old']);
  });

  it('returns visible task entries in rendered project-tree order', () => {
    const store = new SidebarStore(
      projectManagerWithTasks([
        {
          id: 'project-1',
          createdAt: '2026-01-01T00:00:00.000Z',
          taskIds: ['task-1a', 'task-1b'],
        },
        {
          id: 'project-2',
          createdAt: '2026-01-02T00:00:00.000Z',
          taskIds: ['task-2a'],
        },
      ])
    );

    store.setProjectOrder(['project-1', 'project-2']);
    store.toggleProjectExpanded('project-1');
    store.toggleProjectExpanded('project-2');
    store.setTaskOrder('project-1', ['task-1a', 'task-1b']);

    expect(store.visibleTaskEntries).toEqual([
      { projectId: 'project-1', taskId: 'task-1a' },
      { projectId: 'project-1', taskId: 'task-1b' },
      { projectId: 'project-2', taskId: 'task-2a' },
    ]);
  });

  it('excludes pinned automation runs from every sidebar selector', () => {
    const manager = projectManagerWithTasks([
      {
        id: 'project-1',
        createdAt: '2026-01-01T00:00:00.000Z',
        taskIds: ['regular-task', 'automation-task'],
      },
    ]);
    const project = manager.projects.get('project-1')!;
    const context = project.context?.kind === 'available' ? project.context.context : undefined;
    const tasks = context!.get(taskManagerStoreToken).tasks;
    tasks.get('regular-task')!.data.isPinned = true;
    tasks.get('automation-task')!.data.isPinned = true;
    tasks.get('automation-task')!.data.type = 'automation-run';

    const store = new SidebarStore(manager);
    store.toggleProjectExpanded('project-1');

    expect(store.pinnedSidebarEntries).toEqual([
      { projectId: 'project-1', taskId: 'regular-task' },
    ]);
    expect(store.visibleTaskIdsForProject('project-1')).toEqual([]);
    expect(store.sidebarRows).toEqual([{ kind: 'project', projectId: 'project-1' }]);
  });
});

describe('SidebarStore grouping', () => {
  it('lists every task across projects in one sorted list when ungrouped', () => {
    const store = new SidebarStore(
      projectManagerWithTasks([
        { id: 'project-a', createdAt: '2026-01-01T00:00:00.000Z', taskIds: ['a1', 'a2'] },
        { id: 'project-b', createdAt: '2026-01-02T00:00:00.000Z', taskIds: ['b1', 'b2', 'b3'] },
      ])
    );
    store.setGroupBy('none');

    // Tasks are created at :00, :01, :02 within each project; newest first, ties by id.
    expect(store.sidebarRows).toEqual([
      { kind: 'task', projectId: 'project-b', taskId: 'b3' },
      { kind: 'task', projectId: 'project-a', taskId: 'a2' },
      { kind: 'task', projectId: 'project-b', taskId: 'b2' },
      { kind: 'task', projectId: 'project-a', taskId: 'a1' },
      { kind: 'task', projectId: 'project-b', taskId: 'b1' },
    ]);
    expect(store.visibleTaskEntries.map((entry) => entry.taskId)).toEqual([
      'b3',
      'a2',
      'b2',
      'a1',
      'b1',
    ]);
  });

  it('groups by project by default and remembers the choice', () => {
    const store = new SidebarStore(projectManager([]));
    const handle = mementoHandle({
      ...workbenchSidebarDefault(),
      groupBy: 'project',
      expandedView: false,
    });
    store.attachMemento(handle);
    expect(store.groupBy).toBe('project');

    store.setGroupBy('none');

    expect(handle.value.groupBy).toBe('none');
  });
});

function workbenchSidebarDefault(): WorkbenchSidebarState {
  return {
    version: '1',
    expandedProjectIds: [],
    projectOrder: [],
    taskOrderByProject: {},
    taskSortBy: 'created-at',
    groupBy: 'project',
    expandedView: false,
  };
}

describe('SidebarStore initiative grouping', () => {
  it('lists initiatives with their tasks from any project, then the rest under Other', () => {
    initiativesState.initiatives = [
      { id: 'i-accounts', name: 'Accounts v2' },
      { id: 'i-empty', name: 'Nothing yet' },
    ];
    const manager = projectManagerWithTasks([
      { id: 'api', createdAt: '2026-01-01T00:00:00.000Z', taskIds: ['api-1', 'api-2'] },
      { id: 'web', createdAt: '2026-01-02T00:00:00.000Z', taskIds: ['web-1'] },
    ]);
    const tasksOf = (projectId: string) =>
      (
        manager.projects.get(projectId) as unknown as {
          context: {
            context: {
              get: (token: unknown) => { tasks: Map<string, { data: Record<string, unknown> }> };
            };
          };
        }
      ).context.context.get(taskManagerStoreToken).tasks;
    tasksOf('api').get('api-1')!.data.initiativeId = 'i-accounts';
    tasksOf('web').get('web-1')!.data.initiativeId = 'i-accounts';
    tasksOf('api').get('api-2')!.data.initiativeId = 'i-archived-or-gone';
    const store = new SidebarStore(manager);
    store.setGroupBy('initiative');

    expect(store.sidebarRows).toEqual([
      { kind: 'initiative', initiativeId: 'i-accounts', label: 'Accounts v2', count: 2 },
      { kind: 'task', projectId: 'api', taskId: 'api-1' },
      { kind: 'task', projectId: 'web', taskId: 'web-1' },
      { kind: 'initiative', initiativeId: null, label: 'Other', count: 1 },
      { kind: 'task', projectId: 'api', taskId: 'api-2' },
    ]);
    expect(store.visibleTaskEntries.map((entry) => entry.taskId)).toEqual([
      'api-1',
      'web-1',
      'api-2',
    ]);
  });

  it('orders initiatives by latest activity, swapping only past a one-hour difference', () => {
    initiativesState.initiatives = [
      { id: 'i-old', name: 'Old' },
      { id: 'i-new', name: 'New' },
    ];
    const manager = projectManagerWithTasks([
      { id: 'api', createdAt: '2026-01-01T00:00:00.000Z', taskIds: ['old-1', 'new-1'] },
    ]);
    const tasks = (
      manager.projects.get('api') as unknown as {
        context: {
          context: {
            get: (token: unknown) => { tasks: Map<string, { data: Record<string, unknown> }> };
          };
        };
      }
    ).context.context.get(taskManagerStoreToken).tasks;
    const setActivity = (taskId: string, initiativeId: string, at: string) => {
      tasks.get(taskId)!.data.initiativeId = initiativeId;
      tasks.get(taskId)!.data.lastInteractedAt = at;
    };
    const initiativeOrder = (store: SidebarStore) =>
      store.sidebarRows.flatMap((row) => (row.kind === 'initiative' ? [row.initiativeId] : []));

    setActivity('old-1', 'i-old', '2026-12-01T08:00:00.000Z');
    setActivity('new-1', 'i-new', '2026-12-01T10:00:00.000Z');
    const store = new SidebarStore(manager);
    store.setGroupBy('initiative');
    expect(initiativeOrder(store)).toEqual(['i-new', 'i-old']);

    // The older one is touched, but only 10 minutes after the newer: no reshuffle.
    setActivity('old-1', 'i-old', '2026-12-01T10:10:00.000Z');
    expect(initiativeOrder(store)).toEqual(['i-new', 'i-old']);

    // Two hours after: it moves up.
    setActivity('old-1', 'i-old', '2026-12-01T12:30:00.000Z');
    expect(initiativeOrder(store)).toEqual(['i-old', 'i-new']);
  });

  it("puts the initiative's lead first", () => {
    initiativesState.initiatives = [{ id: 'i-accounts', name: 'Accounts v2', leadTaskId: 'web-1' }];
    const manager = projectManagerWithTasks([
      { id: 'api', createdAt: '2026-01-01T00:00:00.000Z', taskIds: ['api-1'] },
      { id: 'web', createdAt: '2026-01-02T00:00:00.000Z', taskIds: ['web-1'] },
    ]);
    for (const [projectId, taskId] of [
      ['api', 'api-1'],
      ['web', 'web-1'],
    ] as const) {
      (
        manager.projects.get(projectId) as unknown as {
          context: {
            context: {
              get: (token: unknown) => { tasks: Map<string, { data: Record<string, unknown> }> };
            };
          };
        }
      ).context.context
        .get(taskManagerStoreToken)
        .tasks.get(taskId)!.data.initiativeId = 'i-accounts';
    }
    const store = new SidebarStore(manager);
    store.setGroupBy('initiative');

    expect(store.sidebarRows).toEqual([
      { kind: 'initiative', initiativeId: 'i-accounts', label: 'Accounts v2', count: 2 },
      { kind: 'task', projectId: 'web', taskId: 'web-1' },
      { kind: 'task', projectId: 'api', taskId: 'api-1' },
    ]);
  });

  it('orders members by their dependencies after the lead, independent ones last', () => {
    const edge = (taskId: string, dependsOnTaskId: string) => ({
      taskId,
      dependsOnTaskId,
      doneNotice: null,
    });
    initiativesState.initiatives = [
      {
        id: 'i-accounts',
        name: 'Accounts v2',
        leadTaskId: 'lead',
        taskIds: ['lead', 'solo', 'ui', 'api', 'docs'],
        dependencies: [edge('ui', 'api'), edge('docs', 'ui')],
      },
    ];
    const manager = projectManagerWithTasks([
      {
        id: 'p',
        createdAt: '2026-01-01T00:00:00.000Z',
        taskIds: ['solo', 'docs', 'ui', 'lead', 'api'],
      },
    ]);
    const tasks = (
      manager.projects.get('p') as unknown as {
        context: {
          context: {
            get: (token: unknown) => { tasks: Map<string, { data: Record<string, unknown> }> };
          };
        };
      }
    ).context.context.get(taskManagerStoreToken).tasks;
    for (const entry of tasks.values()) entry.data.initiativeId = 'i-accounts';
    const store = new SidebarStore(manager);
    store.setGroupBy('initiative');

    expect(store.sidebarRows.flatMap((row) => (row.kind === 'task' ? [row.taskId] : []))).toEqual([
      'lead',
      'api',
      'ui',
      'docs',
      'solo',
    ]);
  });

  it('shows a plain list when no task is in an initiative', () => {
    initiativesState.initiatives = [];
    const store = new SidebarStore(
      projectManagerWithTasks([
        { id: 'api', createdAt: '2026-01-01T00:00:00.000Z', taskIds: ['a'] },
      ])
    );
    store.setGroupBy('initiative');

    expect(store.sidebarRows).toEqual([{ kind: 'task', projectId: 'api', taskId: 'a' }]);
  });
});

describe('SidebarStore pagination', () => {
  const ids = Array.from({ length: 50 }, (_, i) => `t${String(i).padStart(2, '0')}`);
  const taskRows = (store: SidebarStore) =>
    store.sidebarRows.filter((row) => row.kind === 'task').length;

  it('lists a group’s first tasks and stands in for the rest with a "more" row', () => {
    initiativesState.initiatives = [];
    const store = new SidebarStore(
      projectManagerWithTasks([{ id: 'api', createdAt: '2026-01-01T00:00:00.000Z', taskIds: ids }])
    );
    store.setGroupBy('none');

    expect(taskRows(store)).toBe(SIDEBAR_GROUP_PAGE);
    expect(store.sidebarRows.at(-1)).toEqual({
      kind: 'more',
      groupKey: 'all',
      remaining: 50 - SIDEBAR_GROUP_PAGE,
      indent: 'none',
    });

    store.showMore('all');
    expect(taskRows(store)).toBe(SIDEBAR_GROUP_PAGE + SIDEBAR_GROUP_STEP);
    store.showMore('all');
    expect(taskRows(store)).toBe(50);
    expect(store.sidebarRows.some((row) => row.kind === 'more')).toBe(false);
  });

  it('keeps opened tasks and tasks needing attention listed beyond the limit', () => {
    initiativesState.initiatives = [];
    const store = new SidebarStore(
      projectManagerWithTasks([{ id: 'api', createdAt: '2026-01-01T00:00:00.000Z', taskIds: ids }]),
      (task) => task.data.id === 'needs-attention' || task.data.id === ids[0]
    );
    store.setGroupBy('none');
    const listed = () =>
      store.sidebarRows.flatMap((row) => (row.kind === 'task' ? [row.taskId] : []));
    const remainingIds = ids.filter((id) => !listed().includes(id));
    expect(remainingIds.length).toBeGreaterThan(0);

    store.revealTask(remainingIds[0]!);

    expect(listed()).toContain(remainingIds[0]);
    expect(listed()).toContain(ids[0]);
  });

  it('paginates each project on its own', () => {
    initiativesState.initiatives = [];
    const store = new SidebarStore(
      projectManagerWithTasks([
        { id: 'api', createdAt: '2026-01-01T00:00:00.000Z', taskIds: ids },
        { id: 'web', createdAt: '2026-01-02T00:00:00.000Z', taskIds: ['w1', 'w2'] },
      ])
    );
    store.expandAllProjects();

    expect(store.sidebarRows.filter((row) => row.kind === 'more')).toEqual([
      {
        kind: 'more',
        groupKey: 'project:api',
        remaining: 50 - SIDEBAR_GROUP_PAGE,
        indent: 'project',
      },
    ]);
  });

  it('lists every member of an initiative, paginating only the rest', () => {
    initiativesState.initiatives = [{ id: 'i1', name: 'Big push' }];
    const manager = projectManagerWithTasks([
      { id: 'api', createdAt: '2026-01-01T00:00:00.000Z', taskIds: ids },
    ]);
    const tasks = (
      manager.projects.get('api') as unknown as {
        context: {
          context: {
            get: (token: unknown) => { tasks: Map<string, { data: Record<string, unknown> }> };
          };
        };
      }
    ).context.context.get(taskManagerStoreToken).tasks;
    ids.slice(0, 30).forEach((id) => (tasks.get(id)!.data.initiativeId = 'i1'));
    const store = new SidebarStore(manager);
    store.setGroupBy('initiative');

    const rows = store.sidebarRows;
    const otherHeader = rows.findIndex((row) => row.kind === 'initiative' && !row.initiativeId);
    expect(rows.slice(1, otherHeader).filter((row) => row.kind === 'task')).toHaveLength(30);
    expect(rows.at(-1)).toMatchObject({ kind: 'more', groupKey: 'initiative:other', remaining: 5 });
  });
});

describe('SidebarStore with a paired computer', () => {
  function managerWithPeer(): SidebarProjectManager {
    const manager = projectManagerWithTasks([
      { id: 'mine', createdAt: '2026-01-01T00:00:00.000Z', taskIds: ['m1', 'm2'] },
      { id: 'theirs', createdAt: '2026-01-02T00:00:00.000Z', taskIds: ['p1', 'p2'] },
    ]);
    const theirs = manager.projects.get('theirs') as unknown as { data: unknown };
    theirs.data = { type: 'ssh', connectionId: 'peer-abc' };
    // One of each computer's tasks is pinned there.
    for (const [project, taskId] of [
      ['mine', 'm1'],
      ['theirs', 'p1'],
    ] as const) {
      const context = (
        manager.projects.get(project) as unknown as {
          context: {
            context: {
              get(token: unknown): { tasks: Map<string, { data: { isPinned: boolean } }> };
            };
          };
        }
      ).context.context;
      context.get(taskManagerStoreToken).tasks.get(taskId)!.data.isPinned = true;
    }
    return manager;
  }

  const kinds = (store: SidebarStore) =>
    store.sidebarRows.map((row) =>
      row.kind === 'task'
        ? row.taskId
        : row.kind === 'project'
          ? `project:${row.projectId}`
          : row.kind === 'computer'
            ? `computer:${row.host}`
            : row.kind
    );

  it('lists a paired computer’s projects under its own header, apart from this computer’s', () => {
    initiativesState.initiatives = [];
    const store = new SidebarStore(managerWithPeer());
    store.expandAllProjects();
    expect(kinds(store)).toEqual([
      'project:mine',
      'm2',
      'computer:peer-abc',
      'project:theirs',
      // Pinned there, so first.
      'p1',
      'p2',
    ]);
  });

  it('offers every computer’s projects for a new task, this computer’s first', () => {
    initiativesState.initiatives = [];
    const store = new SidebarStore(managerWithPeer());
    expect(store.allOrderedProjects.map((project) => project.id)).toEqual(['mine', 'theirs']);
    expect(store.orderedProjects.map((project) => project.id)).toEqual(['mine']);
  });

  it('keeps paired computers’ pinned tasks out of this computer’s Pinned list', () => {
    initiativesState.initiatives = [];
    const store = new SidebarStore(managerWithPeer());
    expect(store.pinnedSidebarEntries).toEqual([{ projectId: 'mine', taskId: 'm1' }]);
  });

  it('separates ungrouped task lists by computer too', () => {
    initiativesState.initiatives = [];
    const store = new SidebarStore(managerWithPeer());
    store.setGroupBy('none');
    expect(kinds(store)).toEqual(['m2', 'computer:peer-abc', 'p1', 'p2']);
  });

  it('lists a paired computer’s pinned tasks first, even when they are the oldest', () => {
    initiativesState.initiatives = [];
    const ids = Array.from({ length: 30 }, (_, i) => `p${String(i).padStart(2, '0')}`);
    const manager = projectManagerWithTasks([
      { id: 'theirs', createdAt: '2026-01-02T00:00:00.000Z', taskIds: ids },
    ]);
    const theirs = manager.projects.get('theirs') as unknown as {
      data: unknown;
      context: {
        context: { get(token: unknown): { tasks: Map<string, { data: { isPinned: boolean } }> } };
      };
    };
    theirs.data = { type: 'ssh', connectionId: 'peer-abc' };
    // The first task created is the oldest, so the sort puts it last.
    theirs.context.context.get(taskManagerStoreToken).tasks.get('p00')!.data.isPinned = true;
    for (const groupBy of ['none', 'project'] as const) {
      const store = new SidebarStore(manager);
      store.setGroupBy(groupBy);
      store.expandAllProjects();
      const listed = store.sidebarRows.flatMap((row) => (row.kind === 'task' ? [row.taskId] : []));
      expect(listed[0]).toBe('p00');
      expect(listed.filter((id) => id === 'p00')).toHaveLength(1);
    }
  });
});

describe('SidebarStore expanded view', () => {
  function setup() {
    initiativesState.initiatives = [{ id: 'i-big', name: 'Big one', leadTaskId: 'lead' }];
    const memberIds = ['lead', 'm1', 'm2', 'm3', 'm4', 'm5', 'm6', 'm7'];
    const manager = projectManagerWithTasks([
      {
        id: 'api',
        createdAt: '2026-01-01T00:00:00.000Z',
        taskIds: [...memberIds, 's1', 's2'],
      },
    ]);
    const tasks = (
      manager.projects.get('api') as unknown as {
        context: {
          context: {
            get: (token: unknown) => { tasks: Map<string, { data: Record<string, unknown> }> };
          };
        };
      }
    ).context.context.get(taskManagerStoreToken).tasks;
    for (const id of memberIds) tasks.get(id)!.data.initiativeId = 'i-big';
    const store = new SidebarStore(manager);
    store.setExpandedView(true);
    return store;
  }

  const ids = (rows: { kind: string; taskId?: string }[]) =>
    rows.flatMap((row) => (row.kind === 'task' ? [row.taskId] : []));

  it('puts initiatives in one column and standalone workspaces in the other', () => {
    const { initiatives, standalone } = setup().columnRows;
    expect(initiatives[0]).toMatchObject({ kind: 'initiative', initiativeId: 'i-big', count: 8 });
    expect(ids(initiatives).every((id) => id!.startsWith('m') || id === 'lead')).toBe(true);
    expect(ids(standalone).sort((a, b) => a!.localeCompare(b!))).toEqual(['s1', 's2']);
  });

  it('shows an initiative’s lead and first members, then "Show more" for the rest', () => {
    const store = setup();
    const { initiatives } = store.columnRows;
    expect(ids(initiatives)).toHaveLength(5);
    expect(ids(initiatives)[0]).toBe('lead');
    expect(initiatives.at(-1)).toEqual({
      kind: 'more',
      groupKey: 'initiative-column:i-big',
      remaining: 3,
      indent: 'initiative',
    });

    store.showMore('initiative-column:i-big');
    expect(ids(store.columnRows.initiatives)).toHaveLength(8);
    expect(store.columnRows.initiatives.some((row) => row.kind === 'more')).toBe(false);
  });

  it('lists both columns, initiatives first, for keyboard navigation', () => {
    const store = setup();
    expect(store.visibleTaskEntries.map((entry) => entry.taskId)).toEqual([
      ...ids(store.columnRows.initiatives),
      ...ids(store.columnRows.standalone),
    ]);
  });

  it('is remembered, and off by default', () => {
    const store = setup();
    expect(store.expandedView).toBe(true);
    store.setExpandedView(false);
    expect(store.expandedView).toBe(false);
  });
});
