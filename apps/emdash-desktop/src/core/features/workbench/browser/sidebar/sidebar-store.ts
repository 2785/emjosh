import { computed, makeAutoObservable, observable } from 'mobx';
import { initiativeDependencyOrder } from '@core/features/initiatives/api/browser/dependency-view';
import { getInitiativesStore } from '@core/features/initiatives/api/browser/initiatives-store';
import { type ProjectStore } from '@core/features/projects/api/browser/stores/project';
import type { ProjectManagerStore } from '@core/features/projects/api/browser/stores/project-manager';
import { asAvailableProject } from '@core/features/projects/api/browser/stores/project-selectors';
import type { TaskStore } from '@core/features/tasks/api/browser/stores/task-store';
import { taskManagerStoreToken } from '@core/features/tasks/contributions/browser/project-store-tokens';
import {
  workbenchSidebarMemento,
  type WorkbenchSidebarState,
} from '@core/features/workbench/contributions/mementos';
import type { MementoHandle } from '@core/primitives/mementos/browser';
import {
  registeredTaskData,
  unregisteredTaskData,
} from '@core/primitives/task-state/browser/task-state';
import { stableOrderByActivity } from './initiative-order';
export type SidebarTaskSortBy = WorkbenchSidebarState['taskSortBy'];
export type SidebarGroupBy = WorkbenchSidebarState['groupBy'];

export type TaskSortKind = 'created' | 'updated';

export function sortKindFor(sortBy: SidebarTaskSortBy): TaskSortKind {
  return sortBy === 'created-at' ? 'created' : 'updated';
}

export function getSortInstant(task: TaskStore, kind: TaskSortKind): string | undefined {
  const reg = registeredTaskData(task);
  if (reg) {
    if (kind === 'created') return reg.createdAt;
    return reg.lastInteractedAt ?? reg.updatedAt;
  }
  const u = unregisteredTaskData(task);
  if (u) {
    if (kind === 'created') return u.createdAt;
    return u.lastInteractedAt;
  }
  return undefined;
}

function isVisibleRegularTask(task: TaskStore): boolean {
  return (
    task.data.type !== 'automation-run' &&
    (task.state === 'unregistered' || !('archivedAt' in task.data && task.data.archivedAt))
  );
}

export type SidebarRow =
  | { kind: 'project'; projectId: string }
  /** Heads the projects and tasks that live on a paired computer (`peer-<id>`). */
  | { kind: 'computer'; host: string }
  /** Initiative header in the initiative grouping; `initiativeId: null` is "Other". */
  | { kind: 'initiative'; initiativeId: string | null; label: string; count: number }
  | { kind: 'task'; projectId: string; taskId: string }
  /** Stands in for a group's older tasks beyond what it shows; `indent` follows the group. */
  | {
      kind: 'more';
      groupKey: string;
      remaining: number;
      indent: 'project' | 'initiative' | 'none';
    };

/** Tasks a group shows at first, and how many more each "Show more" adds. */
export const SIDEBAR_GROUP_PAGE = 15;
export const SIDEBAR_GROUP_STEP = 30;
/** Members an initiative shows in the expanded view: its lead orchestrates the rest. */
export const INITIATIVE_COLUMN_PAGE = 5;

type TaskEntry = { projectId: string; task: TaskStore };

/** The paired computer a project lives on (`peer-<id>`), or null for this computer's own. */
export function peerHostOf(project: ProjectStore): string | null {
  const data = project.data as { type?: string; connectionId?: string } | undefined;
  return data?.type === 'ssh' && data.connectionId?.startsWith('peer-') ? data.connectionId : null;
}

/** Which projects a sidebar list covers: this computer's own, or one paired computer's. */
type Scope = {
  includes(project: ProjectStore): boolean;
  /** Keeps the paginated groups of different scopes apart. */
  key: string;
  /** Shows pinned tasks in the list: only this computer's get a Pinned section of their own. */
  withPinned: boolean;
};

/**
 * In a list that carries pinned tasks (a paired computer's), they come first. They never get
 * a Pinned section of their own there, and an older pinned task would otherwise sit behind
 * "Show more".
 */
function pinnedFirst<T extends { task: TaskStore }>(entries: T[], scope: Scope): T[] {
  if (!scope.withPinned) return entries;
  return [
    ...entries.filter(({ task }) => task.data.isPinned),
    ...entries.filter(({ task }) => !task.data.isPinned),
  ];
}

const LOCAL_SCOPE: Scope = {
  includes: (project) => peerHostOf(project) === null,
  key: '',
  withPinned: false,
};

const peerScope = (host: string): Scope => ({
  includes: (project) => peerHostOf(project) === host,
  key: `${host}:`,
  withPinned: true,
});

export class SidebarStore {
  private _handle: MementoHandle<WorkbenchSidebarState> | undefined;
  private _fallbackState: WorkbenchSidebarState = workbenchSidebarMemento.default;
  private readonly _revealedProjectIds = observable.set<string>();
  /** Tasks opened this session: they stay listed even when a group would hide them. */
  private readonly _revealedTaskIds = observable.set<string>();
  /** How many tasks each group shows, once "Show more" was used (this session only). */
  private readonly _groupLimits = observable.map<string, number>();
  /**
   * The initiatives' order as last shown, so the list only reorders on a real change in activity
   * (see stableOrderByActivity). Not observable: it is a cache the row computation reads and writes.
   */
  private _initiativeOrder: string[] = [];

  /**
   * @param keepVisible tasks a group always lists, however old (e.g. an agent is working or
   *   left something unseen).
   */
  constructor(
    private readonly projectManager: ProjectManagerStore,
    private readonly keepVisible: (task: TaskStore) => boolean = () => false
  ) {
    // `_handle` must stay observable: computeds reading `state` before the
    // memento handle is attached would otherwise capture zero dependencies
    // and freeze at the fallback value forever.
    makeAutoObservable<
      SidebarStore,
      | '_fallbackState'
      | '_handle'
      | '_revealedProjectIds'
      | '_revealedTaskIds'
      | '_groupLimits'
      | '_initiativeOrder'
      | 'projectManager'
      | 'keepVisible'
    >(this, {
      _fallbackState: false,
      _handle: observable.ref,
      _revealedProjectIds: false,
      _revealedTaskIds: false,
      _groupLimits: false,
      _initiativeOrder: false,
      projectManager: false,
      keepVisible: false,
      expandedProjectIds: computed.struct,
      sidebarRows: computed,
      pinnedSidebarEntries: computed,
    });
  }

  get projectOrder(): string[] {
    return this.state.projectOrder;
  }

  get taskOrderByProject(): Record<string, string[]> {
    return this.state.taskOrderByProject;
  }

  get expandedProjectIds(): ReadonlySet<string> {
    return new Set([...this.state.expandedProjectIds, ...this._revealedProjectIds]);
  }

  get taskSortBy(): SidebarTaskSortBy {
    return this.state.taskSortBy;
  }

  get groupBy(): SidebarGroupBy {
    return this.state.groupBy ?? 'project';
  }

  setGroupBy(groupBy: SidebarGroupBy): void {
    this.updateState((current) => ({ ...current, groupBy }));
  }

  attachMemento(handle: MementoHandle<WorkbenchSidebarState>): void {
    if (this._handle) throw new Error('Sidebar memento is already attached');
    this._handle = handle;
  }

  /** This computer's own projects, in sidebar order (paired computers' are listed by `sidebarRows`). */
  get orderedProjects(): ProjectStore[] {
    return this.orderedProjectsIn(LOCAL_SCOPE);
  }

  /** Every project a task can be created in: this computer's, then each paired computer's. */
  get allOrderedProjects(): ProjectStore[] {
    const hosts = new Set<string>();
    for (const project of this.projectManager.projects.values()) {
      const host = peerHostOf(project);
      if (host) hosts.add(host);
    }
    return [
      ...this.orderedProjectsIn(LOCAL_SCOPE),
      ...[...hosts].sort().flatMap((host) => this.orderedProjectsIn(peerScope(host))),
    ];
  }

  private orderedProjectsIn(scope: Scope): ProjectStore[] {
    const all = Array.from(this.projectManager.projects.values()).filter(scope.includes);

    return [...all].sort((a, b) => {
      const ai = this.projectOrder.indexOf(a.id);
      const bi = this.projectOrder.indexOf(b.id);
      if (ai === -1 && bi === -1) return this.compareSidebarProjects(a, b);
      if (ai === -1) return -1;
      if (bi === -1) return 1;
      return ai - bi;
    });
  }

  /** This computer's rows, then a headed section for each paired computer with projects here. */
  get sidebarRows(): SidebarRow[] {
    if (this.expandedView) {
      const { initiatives, standalone } = this.columnRows;
      return [...initiatives, ...standalone];
    }
    const rows = this.rowsFor(LOCAL_SCOPE);
    const hosts = new Set<string>();
    for (const project of this.projectManager.projects.values()) {
      const host = peerHostOf(project);
      if (host) hosts.add(host);
    }
    for (const host of [...hosts].sort()) {
      rows.push({ kind: 'computer', host }, ...this.rowsFor(peerScope(host)));
    }
    return rows;
  }

  private rowsFor(scope: Scope): SidebarRow[] {
    if (this.groupBy === 'none') return this.flatTaskRows(scope);
    if (this.groupBy === 'initiative') return this.initiativeRows(scope);
    const rows: SidebarRow[] = [];
    for (const project of this.orderedProjectsIn(scope)) {
      const projectId = project.id;
      rows.push({ kind: 'project', projectId });
      const context = asAvailableProject(project);
      if (this.expandedProjectIds.has(projectId) && context) {
        const tasks = Array.from(context.get(taskManagerStoreToken).tasks.values()).filter(
          isVisibleRegularTask
        );
        const manualOrder = this.taskOrderByProject[projectId];
        const ordered = manualOrder?.length
          ? this.mergeTaskOrder(projectId, tasks)
          : this.sortTasksForSidebar(tasks);
        rows.push(
          ...this.paginate(
            `${scope.key}project:${projectId}`,
            pinnedFirst(
              ordered
                .filter((task) => scope.withPinned || !task.data.isPinned)
                .map((task) => ({ projectId, task })),
              scope
            ),
            'project'
          )
        );
      }
    }
    return rows;
  }

  /**
   * The visible tasks of a scope split by initiative: each initiative with its members (the lead
   * first, then members in landing order, then the independent ones), newest activity first, and
   * the tasks that belong to none.
   */
  private initiativeGroups(scope: Scope): {
    groups: { initiativeId: string; label: string; members: TaskEntry[] }[];
    other: TaskEntry[];
  } {
    const { byId, initiatives } = getInitiativesStore();
    const grouped = new Map<string | null, TaskEntry[]>();
    for (const entry of this.visibleUnpinnedTasks(scope)) {
      const initiativeId = registeredTaskData(entry.task)?.initiativeId;
      const key = initiativeId && byId.has(initiativeId) ? initiativeId : null;
      const group = grouped.get(key);
      if (group) group.push(entry);
      else grouped.set(key, [entry]);
    }
    // Newest activity first, but a neighbour is only passed by one that is over an hour newer.
    const activity = new Map<string, number>();
    for (const initiative of initiatives) {
      const members = grouped.get(initiative.id);
      if (!members?.length) continue;
      activity.set(
        initiative.id,
        Math.max(
          0,
          ...members.map(({ task }) => Date.parse(getSortInstant(task, 'updated') ?? '') || 0)
        )
      );
    }
    this._initiativeOrder = stableOrderByActivity(this._initiativeOrder, activity);
    const groups: { initiativeId: string; label: string; members: TaskEntry[] }[] = [];
    for (const initiativeId of this._initiativeOrder) {
      const initiative = byId.get(initiativeId);
      const unordered = grouped.get(initiativeId);
      if (!initiative || !unordered?.length) continue;
      // The lead heads its initiative's list, then members that are part of a dependency in
      // landing order (those on or behind a cycle after them), then the independent ones.
      const { ranks } = initiativeDependencyOrder(initiative);
      const linked = new Set(initiative.dependencies.flatMap((d) => [d.taskId, d.dependsOnTaskId]));
      const sortKey = (entry: TaskEntry) => {
        const id = entry.task.data.id;
        if (id === initiative.leadTaskId) return 0;
        if (!linked.has(id)) return Number.MAX_SAFE_INTEGER;
        return ranks.get(id) ?? Number.MAX_SAFE_INTEGER - 1;
      };
      groups.push({
        initiativeId: initiative.id,
        label: initiative.name,
        members: [...unordered].sort((x, y) => sortKey(x) - sortKey(y)),
      });
    }
    return { groups, other: grouped.get(null) ?? [] };
  }

  /** The ungrouped list split under initiative headers, then "Other" for the rest. */
  private initiativeRows(scope: Scope): SidebarRow[] {
    const { groups, other } = this.initiativeGroups(scope);
    const rows: SidebarRow[] = [];
    for (const { initiativeId, label, members } of groups) {
      rows.push(
        { kind: 'initiative', initiativeId, label, count: members.length },
        // Initiatives list every member: they get archived as a whole, so they stay short.
        ...members.map(
          ({ projectId, task }): SidebarRow => ({ kind: 'task', projectId, taskId: task.data.id })
        )
      );
    }
    if (rows.length === 0) return this.paginate(`${scope.key}all`, other, 'none');
    if (other.length > 0) {
      rows.push(
        { kind: 'initiative', initiativeId: null, label: 'Other', count: other.length },
        ...this.paginate(`${scope.key}initiative:other`, other, 'initiative')
      );
    }
    return rows;
  }

  /** Whether the sidebar shows initiatives and standalone workspaces in two columns. */
  get expandedView(): boolean {
    return this.state.expandedView ?? false;
  }

  setExpandedView(expandedView: boolean): void {
    this.updateState((current) => ({ ...current, expandedView }));
  }

  /**
   * The expanded view's columns. Initiatives: each with its first few members (its lead
   * orchestrates the rest) and "Show more". Workspaces: this computer's standalone ones, then
   * a headed section for each paired computer.
   */
  get columnRows(): { initiatives: SidebarRow[]; standalone: SidebarRow[] } {
    const { groups, other } = this.initiativeGroups(LOCAL_SCOPE);
    const initiatives: SidebarRow[] = [];
    for (const { initiativeId, label, members } of groups) {
      initiatives.push(
        { kind: 'initiative', initiativeId, label, count: members.length },
        ...this.paginate(
          `initiative-column:${initiativeId}`,
          members,
          'initiative',
          INITIATIVE_COLUMN_PAGE
        )
      );
    }
    const standalone = this.paginate('standalone-column', other, 'none');
    const hosts = new Set<string>();
    for (const project of this.projectManager.projects.values()) {
      const host = peerHostOf(project);
      if (host) hosts.add(host);
    }
    for (const host of [...hosts].sort()) {
      standalone.push({ kind: 'computer', host }, ...this.rowsFor(peerScope(host)));
    }
    return { initiatives, standalone };
  }

  /** Every visible unpinned task across available projects, in one sorted list. */
  private flatTaskRows(scope: Scope): SidebarRow[] {
    return this.paginate(`${scope.key}all`, this.visibleUnpinnedTasks(scope), 'none');
  }

  /**
   * A group's first tasks, plus any later ones that must stay listed (opened this session, or
   * {@link keepVisible}), then a "more" row standing in for the rest. Keeps the sidebar short
   * with hundreds of unarchived tasks.
   */
  private paginate(
    groupKey: string,
    entries: readonly TaskEntry[],
    indent: Extract<SidebarRow, { kind: 'more' }>['indent'],
    firstPage: number = SIDEBAR_GROUP_PAGE
  ): SidebarRow[] {
    const limit = this._groupLimits.get(groupKey) ?? firstPage;
    const rows: SidebarRow[] = [];
    let remaining = 0;
    entries.forEach(({ projectId, task }, index) => {
      if (
        index < limit ||
        task.data.isPinned ||
        this._revealedTaskIds.has(task.data.id) ||
        this.keepVisible(task)
      ) {
        rows.push({ kind: 'task', projectId, taskId: task.data.id });
      } else {
        remaining++;
      }
    });
    if (remaining > 0) rows.push({ kind: 'more', groupKey, remaining, indent });
    return rows;
  }

  /** Lists more of a group's older tasks. */
  showMore(groupKey: string): void {
    const first = groupKey.startsWith('initiative-column:')
      ? INITIATIVE_COLUMN_PAGE
      : SIDEBAR_GROUP_PAGE;
    const limit = this._groupLimits.get(groupKey) ?? first;
    this._groupLimits.set(groupKey, limit + SIDEBAR_GROUP_STEP);
  }

  /** Keeps a task listed for the rest of the session, e.g. once it was opened. */
  revealTask(taskId: string): void {
    this._revealedTaskIds.add(taskId);
  }

  private visibleUnpinnedTasks(
    scope: Scope = LOCAL_SCOPE
  ): { projectId: string; task: TaskStore }[] {
    const pairs: { projectId: string; task: TaskStore }[] = [];
    for (const project of this.projectManager.projects.values()) {
      if (!scope.includes(project)) continue;
      const context = asAvailableProject(project);
      if (!context) continue;
      for (const task of context.get(taskManagerStoreToken).tasks.values()) {
        if (isVisibleRegularTask(task) && (scope.withPinned || !task.data.isPinned)) {
          pairs.push({ projectId: project.id, task });
        }
      }
    }
    pairs.sort((a, b) => this.compareSidebarTasks(a.task, b.task));
    return pinnedFirst(pairs, scope);
  }

  /** Visible unpinned tasks in the same order they are rendered in the project tree. */
  get visibleTaskEntries(): { projectId: string; taskId: string }[] {
    return this.sidebarRows
      .filter((row): row is Extract<SidebarRow, { kind: 'task' }> => row.kind === 'task')
      .map(({ projectId, taskId }) => ({ projectId, taskId }));
  }

  /** This computer's pinned tasks from available Project contexts, in project-tree sort order. */
  get pinnedSidebarEntries(): { projectId: string; taskId: string }[] {
    const pairs: { projectId: string; task: TaskStore }[] = [];
    for (const project of this.projectManager.projects.values()) {
      if (!LOCAL_SCOPE.includes(project)) continue;
      const context = asAvailableProject(project);
      if (!context) continue;
      const projectId = project.id;
      for (const task of context.get(taskManagerStoreToken).tasks.values()) {
        if (!isVisibleRegularTask(task) || !task.data.isPinned) continue;
        pairs.push({ projectId, task });
      }
    }
    pairs.sort((a, b) => this.compareSidebarTasks(a.task, b.task));
    return pairs.map(({ projectId, task }) => ({ projectId, taskId: task.data.id }));
  }

  /**
   * Visible unpinned task IDs for a project in sidebar order. Archived tasks are
   * and automation tasks are excluded. Independent of expand state so Next/Previous
   * Task navigation works even when the project is collapsed.
   */
  visibleTaskIdsForProject(projectId: string): string[] {
    const project = this.projectManager.projects.get(projectId);
    if (!project) return [];
    const context = asAvailableProject(project);
    if (!context) return [];
    const tasks = Array.from(context.get(taskManagerStoreToken).tasks.values()).filter(
      (task) => isVisibleRegularTask(task) && !task.data.isPinned
    );
    const manualOrder = this.taskOrderByProject[projectId];
    const ordered = manualOrder?.length
      ? this.mergeTaskOrder(projectId, tasks)
      : this.sortTasksForSidebar(tasks);
    return ordered.map((t) => t.data.id);
  }

  get isEmpty(): boolean {
    return this.projectManager.projects.size === 0;
  }

  /** Called on first load when no snapshot exists — expand all known projects. */
  expandAllProjects(): void {
    this.updateState((current) => ({
      ...current,
      expandedProjectIds: [...this.projectManager.projects.values()].map((project) => project.id),
    }));
  }

  toggleProjectExpanded(projectId: string): void {
    const isPersisted = this.state.expandedProjectIds.includes(projectId);
    const isRevealed = this._revealedProjectIds.has(projectId);
    if (isPersisted || isRevealed) {
      this._revealedProjectIds.delete(projectId);
      if (isPersisted) {
        this.updateExpandedProjects((ids) => ids.filter((id) => id !== projectId));
      }
      return;
    }
    this.updateExpandedProjects((ids) => [...ids, projectId]);
  }

  revealProject(projectId: string): void {
    if (!this.expandedProjectIds.has(projectId)) {
      this._revealedProjectIds.add(projectId);
    }
  }

  setTaskSortBy(sortBy: SidebarTaskSortBy): void {
    this.updateState((current) => ({ ...current, taskSortBy: sortBy }));
  }

  /** Set the sort key and clear all manual task orders so the list fully re-sorts. */
  applySort(sortBy: SidebarTaskSortBy): void {
    this.updateState((current) => ({
      ...current,
      taskSortBy: sortBy,
      taskOrderByProject: {},
    }));
  }

  setProjectOrder(ids: string[]): void {
    this.updateState((current) => ({ ...current, projectOrder: ids }));
  }

  mergeTaskOrder(projectId: string, tasks: TaskStore[]): TaskStore[] {
    const stored = this.taskOrderByProject[projectId] ?? [];
    const byId = new Map(tasks.map((t) => [t.data.id, t] as const));
    const seen = new Set<string>();
    const result: TaskStore[] = [];
    for (const id of stored) {
      const t = byId.get(id);
      if (t) {
        result.push(t);
        seen.add(id);
      }
    }
    // New tasks (not in the manual order) are sorted by date and prepended so
    // they always appear at the top rather than buried after manually-ordered tasks.
    const newTasks = tasks
      .filter((t) => !seen.has(t.data.id))
      .sort((a, b) => this.compareSidebarTasks(a, b));
    return [...newTasks, ...result];
  }

  setTaskOrder(projectId: string, orderedIds: string[]): void {
    this.updateState((current) => ({
      ...current,
      taskOrderByProject: { ...current.taskOrderByProject, [projectId]: orderedIds },
    }));
  }

  private get state(): WorkbenchSidebarState {
    return this._handle?.value ?? this._fallbackState;
  }

  private updateState(update: (current: WorkbenchSidebarState) => WorkbenchSidebarState): void {
    if (this._handle) {
      this._handle.update(update);
    } else {
      this._fallbackState = update(this._fallbackState);
    }
  }

  private updateExpandedProjects(update: (current: string[]) => string[]): void {
    this.updateState((current) => ({
      ...current,
      expandedProjectIds: update(current.expandedProjectIds),
    }));
  }

  private compareSidebarTasks(a: TaskStore, b: TaskStore): number {
    const kind = sortKindFor(this.taskSortBy);
    const ia = getSortInstant(a, kind) ?? '';
    const ib = getSortInstant(b, kind) ?? '';
    const d = ib.localeCompare(ia);
    if (d !== 0) return d;
    return a.data.id.localeCompare(b.data.id);
  }

  private compareSidebarProjects(a: ProjectStore, b: ProjectStore): number {
    const d = b.createdAt.localeCompare(a.createdAt);
    if (d !== 0) return d;
    return a.id.localeCompare(b.id);
  }

  private sortTasksForSidebar(tasks: TaskStore[]): TaskStore[] {
    return [...tasks].sort((a, b) => this.compareSidebarTasks(a, b));
  }
}
