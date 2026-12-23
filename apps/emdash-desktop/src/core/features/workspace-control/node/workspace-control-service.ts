import type { AgentBrowserPort } from '@core/features/browser/api/agent-browser';
import {
  isInitiativeEvent,
  type Initiative,
  type InitiativeDependency,
  type InitiativeMessage,
  type InitiativeMessageKind,
} from '@core/features/initiatives/api/contract';
import { dependencyOrder } from '@core/features/initiatives/api/dependency-order';
import {
  labelledName,
  normalizeLabel,
  workspaceChip,
  workspaceRef,
} from '@core/features/initiatives/api/labels';
import { ensureUniqueTaskDisplayName, isRandomTaskName } from '@core/features/tasks/api/task-names';
import {
  DEFAULT_WATCH_KINDS,
  prWatchSchema,
  type ChangeKind,
  type PrWatch,
} from '@core/primitives/event-sources/api/protocol';
import type { AppApi } from './app-api';
import type { PromptPlacement, WorkspaceConversations } from './workspace-conversations';
import { buildDigest, type DigestFacts } from './workspace-digest';

/**
 * Workspace control: what an agent (inside Emjosh today, any MCP client later) can do with
 * Emjosh's projects and workspaces. Transport-agnostic; the MCP endpoint is one adapter.
 * "Workspace" here is a task: a branch/worktree plus its conversations.
 */

export type ControlProject = { id: string; name: string; path: string };

export type ControlPullRequest = {
  url: string;
  number?: number;
  title: string;
  state: 'open' | 'merged' | 'closed' | 'draft';
};

/** One pull request (GitHub) or merge request (GitLab) tied to a workspace's branch. */
export type ControlReview = {
  provider: string;
  /** `owner/name` (GitHub) or `group/project` (GitLab). */
  repository: string;
  number?: number;
  url: string;
  title: string;
  state: 'open' | 'merged' | 'closed' | 'draft';
  /** The reviewers' verdict where the provider reports one, e.g. approved. */
  reviewDecision?: string;
  /** The combined state of its checks or pipeline. */
  checks?: 'passing' | 'failing' | 'pending';
  updatedAt: string;
  /** When the app last fetched its details. */
  refreshedAt?: string;
};

/** A workspace's reviews by provider; a workspace can have several of each, across repos. */
export type ControlReviews = { github: ControlReview[]; gitlab: ControlReview[] };

export type AgentOptionsEntry = {
  agent: string;
  name: string;
  /** The settings new workspaces of this agent start with unless told otherwise. */
  defaults: Record<string, string | boolean>;
  options: { id: string; name: string; kind: string; values: { value: string; name: string }[] }[];
};

export type ControlWorkspace = {
  id: string;
  name: string;
  projectId: string;
  projectName: string;
  branch: string | null;
  archived: boolean;
  agentStatus: string | null;
  lastActivityAt: string | null;
  initiativeId: string | null;
  /** Short name within its initiative (e.g. "F"); absent outside one or without a label. */
  label?: string;
  /**
   * Markdown link that opens the workspace (its label, else its name); write it as is when
   * naming the workspace to the user.
   */
  link?: string;
  /** The user or the lead marked the workspace done (its task status). */
  markedDone?: boolean;
  pullRequest: ControlPullRequest | null;
  /**
   * Every pull request and merge request the app found for its branch, by provider (the one
   * above is the current of them). Absent when there are none.
   */
  reviews?: ControlReviews;
  /**
   * The order its initiative's workspaces should land in, from what they declared they depend
   * on. Absent unless the workspace is part of a dependency (it depends on one, or one depends
   * on it).
   */
  dependencyOrder?: WorkspaceDependencyOrder;
  /**
   * In an initiative: its latest status event and latest message, including the quiet ones
   * (status events, `fyi`) that aren't pushed into the lead's chat.
   */
  initiativeActivity?: ControlInitiativeActivity;
};

export type ControlInitiativeActivity = {
  lastEvent: Pick<InitiativeMessage, 'kind' | 'body' | 'createdAt'> | null;
  lastMessage: Pick<InitiativeMessage, 'kind' | 'toTaskId' | 'body' | 'createdAt'> | null;
};

export type WorkspaceDependencyOrder = {
  /** 1 lands first; workspaces that can land in parallel share a rank. Null on or behind a cycle. */
  rank: number | null;
  inCycle?: true;
  dependsOn: {
    workspaceId: string;
    name: string;
    /** Why it looks done (e.g. "PR #12 merged"): the dependency can probably be dropped. */
    looksDone: string | null;
  }[];
  /** The workspaces it depends on that don't look done yet. */
  waitingOn: string[];
};

export type CreateWorkspaceInput = {
  projectId: string;
  name?: string;
  baseBranch?: string;
  prompt?: string;
  /** Agent for the first conversation; defaults to the calling workspace's agent. */
  provider?: string;
  /**
   * Session settings for the first conversation (model, effort, permission mode), by the agent's
   * option ids. They override the caller's (when it runs the same agent) and the agent's saved
   * preferences.
   */
  options?: Record<string, string | boolean>;
  /** Agent account (id or name) the first conversation runs under; see agent_accounts. */
  account?: string;
  /**
   * Run in the project folder itself, with no new git worktree or branch: for workspaces that
   * don't change the repository (an assistant, coordination).
   */
  inPlace?: boolean;
  /** Initiative to put the new workspace in. */
  initiativeId?: string;
  /** Its label in the initiative; the next free letter when omitted, none with null. */
  label?: string | null;
};

export type WorkspaceTip = {
  projectId: string;
  /** The worktree, where git commands for it run. */
  path: string;
  sha: string;
  /** Commits were made on it after the workspace started (a fresh branch is its base commit). */
  workedOn: boolean;
  /**
   * Why HEAD isn't the branch's real tip right now (e.g. "mid-rebase", "detached HEAD"); such
   * a workspace isn't compared with others. Null when its branch is checked out normally.
   */
  unsettled?: string | null;
};

/** What a task listens to beyond messages addressed to it (see InitiativesService). */
export type InitiativeSubscription = {
  topic: 'messages' | 'events';
  sourceTaskId: string | null;
};

type SubscriptionChange = {
  initiativeId: string;
  taskId: string;
  topic: InitiativeSubscription['topic'];
  sourceTaskIds?: string[];
};

/** The initiative operations workspace control needs (see InitiativesService). */
export type ControlInitiatives = {
  list(): Promise<Initiative[]>;
  get(id: string): Promise<Initiative | null>;
  create(name: string): Promise<Initiative>;
  update(id: string, changes: { pushMessages?: boolean }): Promise<void>;
  setLead(initiativeId: string, taskId: string | null): Promise<void>;
  assertCanJoin(initiativeId: string, label?: string | null): Promise<void>;
  subscriptions(initiativeId: string, taskId: string): Promise<InitiativeSubscription[]>;
  subscribe(input: SubscriptionChange): Promise<InitiativeSubscription[]>;
  unsubscribe(input: SubscriptionChange): Promise<InitiativeSubscription[]>;
  setTaskInitiative(
    taskIds: string[],
    initiativeId: string | null,
    options?: { label?: string | null }
  ): Promise<void>;
  setLabel(taskId: string, label: string | null): Promise<void>;
  /** Every live dependency; stale ones (archived or deleted tasks) are dropped on the way. */
  dependencies(): Promise<(InitiativeDependency & { initiativeId: string })[]>;
  setDependencies(taskId: string, dependsOnTaskIds: string[]): Promise<void>;
  removeDependency(dependency: { taskId: string; dependsOnTaskId: string }): Promise<void>;
  setDependencyDoneNotice(
    dependency: { taskId: string; dependsOnTaskId: string },
    doneNotice: string | null
  ): Promise<void>;
  initiativeOfTask(taskId: string): Promise<Initiative | null>;
  post(input: {
    initiativeId: string;
    fromTaskId: string | null;
    toTaskId?: string | null;
    kind?: InitiativeMessage['kind'];
    body: string;
  }): Promise<InitiativeMessage>;
  /** Each sending task's latest status event and message (see InitiativesService.activity). */
  activity?(initiativeId: string): Promise<Map<string, ControlInitiativeActivity>>;
  messages(input: {
    initiativeId: string;
    forTaskId?: string;
    afterId?: string;
    limit?: number;
  }): Promise<InitiativeMessage[]>;
  /** Moves `fromTaskId`'s dependencies and dependents onto `intoTaskId`; reports skipped ones. */
  moveDependencies(fromTaskId: string, intoTaskId: string): Promise<{ skipped: string[] }>;
  waitForMessages(
    input: { initiativeId: string; forTaskId?: string; afterId?: string },
    timeoutMs: number
  ): Promise<InitiativeMessage[]>;
};

const MAX_WAIT_SECONDS = 300;

/** Who is calling: the conversation an Emjosh agent runs in, or an external client. */
export type ControlCaller = { conversationId: string | null };

export type WorkspaceActivity = {
  pinned: boolean;
  conversations: {
    id: string;
    status: string | null;
    /** When input was last sent to its live session; null when it has none. */
    lastInputAt: number | null;
  }[];
};

const isBusy = (status: string | null) =>
  status === 'working' || status === 'background' || status === 'awaiting-input';

/** What an agent can do with the user's other computers (the peer service, as the tools use it). */
export type PeerTools = {
  list(): Promise<{ id: string; name: string; url: string }[]>;
  workspaces(computer: string): Promise<unknown[]>;
  send(
    computer: string,
    input: {
      workspaceId: string;
      message: string;
      conversationId?: string;
      placement?: string;
      fromWorkspace?: string;
    }
  ): Promise<unknown>;
  upload(
    computer: string,
    input: { localPath: string; remotePath?: string; overwrite?: boolean }
  ): Promise<unknown>;
  download(
    computer: string,
    input: { remotePath: string; localPath?: string; overwrite?: boolean }
  ): Promise<unknown>;
};

export type WorkspaceControlDeps = {
  listProjects(): Promise<ControlProject[]>;
  /** Registers an existing local directory as a project. */
  addProject(input: { path: string; name: string }): Promise<ControlProject>;
  /** Clones a repository into `parentDirectory` (the repositories folder by default). */
  cloneProject(input: {
    repositoryUrl: string;
    name: string;
    parentDirectory?: string;
  }): Promise<ControlProject>;
  renameProject(projectId: string, name: string): Promise<void>;
  /** Removes the project from Emjosh, with its workspaces; repository files stay. */
  removeProject(projectId: string): Promise<void>;
  listWorkspaces(filter: {
    projectId?: string;
    includeArchived: boolean;
  }): Promise<Omit<ControlWorkspace, 'pullRequest'>[]>;
  /** Every review found for a branch, across the project's repositories and providers. */
  reviewsForBranch?(projectId: string, branch: string): Promise<ControlReview[]>;
  pullRequestForBranch(projectId: string, branch: string): Promise<ControlPullRequest | null>;
  pullRequestWatches?: {
    get(workspaceId: string): Promise<PrWatch[]>;
    set(workspaceId: string, watches: PrWatch[]): Promise<void>;
    delivering(): boolean;
  };
  /** `options`: the conversation's own session settings, such as its permission mode. */
  /** Whether the user pinned the workspace, and what each of its conversations is doing. */
  workspaceActivity?(taskId: string): Promise<WorkspaceActivity>;
  callerContext(conversationId: string): Promise<{
    taskId: string;
    provider: string;
    options?: Record<string, string | boolean>;
    /** The agent account the conversation runs under, if any. */
    accountId?: string;
  } | null>;
  archiveWorkspace(projectId: string, taskId: string): Promise<void>;
  restoreWorkspace(projectId: string, taskId: string): Promise<void>;
  renameWorkspace(projectId: string, taskId: string, name: string): Promise<void>;
  /** Sets or clears the workspace's done mark (its task status). */
  setWorkspaceDone?(taskId: string, done: boolean): Promise<void>;
  /** The base branch the workspace's branch was merged into since it started; else null. */
  branchMergedInto?(workspaceId: string): Promise<string | null>;
  /** The commit a local worktree workspace is on; null for other workspaces. */
  workspaceTip?(workspaceId: string): Promise<WorkspaceTip | null>;
  /** Whether commit `ancestor` is in the history of `descendant`, in the repository at `cwd`. */
  isAncestor?(cwd: string, ancestor: string, descendant: string): Promise<boolean>;
  /** The workspace's uncommitted changes (`git status --porcelain` lines). */
  uncommittedChanges?(workspaceId: string): Promise<string[]>;
  /** The workspace's commits since its base branch, newest first, one line each. */
  commitLog?(workspaceId: string): Promise<string[]>;
  /** Sends text into the workspace's agent chat; false when it has no chat to send to. */
  sendToWorkspaceChat?(workspaceId: string, text: string): Promise<boolean>;
  /** How long a fold waits for the folded workspace's agent to hand off (default 10 minutes). */
  handoffTimeoutMs?: number;
  createWorkspace(
    input: CreateWorkspaceInput & {
      provider: string | undefined;
      /** Publish the branch to the remote (default true). */
      pushBranch?: boolean;
      /** Session settings for the first conversation, over the provider's saved preferences. */
      options?: Record<string, string | boolean>;
      /** The caller's own account, used unless `account` names another (same agent only). */
      inheritedAccountId?: string;
    }
  ): Promise<{
    id: string;
    name: string;
    branch: string | null;
    /** What the agent was actually started with. */
    agent?: { provider: string; account?: string; options: Record<string, string | boolean> };
  }>;
  /** The agents' models, efforts and modes, optionally one agent or those matching a word. */
  agentOptions?(filter: { agent?: string; match?: string }): Promise<AgentOptionsEntry[]>;
  /** An agent account's id from its id or name; throws, listing the options, when unknown. */
  resolveAgentAccount?(providerId: string, reference: string): Promise<string>;
  /** Accounts by agent, with the names (not values) of the variables each sets. */
  listAgentAccounts?(): Promise<
    Record<string, { id: string; name: string; variables: string[] }[]>
  >;
  onArchived?(caller: ControlCaller, workspaces: { id: string; name: string }[]): void;
  initiatives?: ControlInitiatives;
  /** The rest of the app, for whatever the dedicated operations don't cover. */
  appApi?: AppApi;
  /** Browser pages agents can drive. */
  browser?: AgentBrowserPort;
  /** The user's other computers: their workspaces, messages to them, files to and from them. */
  peers?: PeerTools;
  /** Operations on workspaces' agent chats: settings, messages, stopping, new agents. */
  conversations?: WorkspaceConversations;
  /** What the app knows about each workspace's agent chats, for the digest. */
  workspaceFacts?(
    workspaces: { id: string; projectId: string }[]
  ): Promise<Record<string, DigestFacts>>;
};

function baseName(path: string): string {
  return (
    path
      .replace(/[\\/]+$/, '')
      .split(/[\\/]/)
      .pop() ?? path
  );
}

/** "git@github.com:org/repo.git" or "https://github.com/org/repo" → "repo". */
export function repositoryName(url: string): string {
  return (
    url
      .replace(/[\\/]+$/, '')
      .split(/[\\/:]/)
      .pop()
      ?.replace(/\.git$/, '') ?? ''
  );
}

/**
 * Workspace names are plain text; a branch-style slug ("investigate-jit-fund-reversal") becomes
 * words ("Investigate jit fund reversal"). Anything else is kept as written.
 */
export function humanizeSlug(name: string): string {
  const trimmed = name.trim();
  if (!/^[a-z0-9]+(?:[-_][a-z0-9]+)+$/.test(trimmed)) return trimmed;
  const words = trimmed.replace(/[-_]+/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export class WorkspaceControlService {
  constructor(private readonly deps: WorkspaceControlDeps) {}

  listProjects(): Promise<ControlProject[]> {
    return this.deps.listProjects();
  }

  addProject(input: { path: string; name?: string }): Promise<ControlProject> {
    const path = input.path.trim();
    if (!path) throw new Error('A project needs a path.');
    return this.deps.addProject({ path, name: input.name?.trim() || baseName(path) });
  }

  cloneProject(input: {
    repositoryUrl: string;
    name?: string;
    parentDirectory?: string;
  }): Promise<ControlProject> {
    const repositoryUrl = input.repositoryUrl.trim();
    const name = input.name?.trim() || repositoryName(repositoryUrl);
    if (!repositoryUrl || !name)
      throw new Error('Pass a repository URL (and a name if it has none).');
    return this.deps.cloneProject({
      repositoryUrl,
      name,
      parentDirectory: input.parentDirectory?.trim() || undefined,
    });
  }

  async renameProject(input: { projectId: string; name: string }): Promise<void> {
    const name = input.name.trim();
    if (!name) throw new Error('A project needs a name.');
    await this.requireProject(input.projectId);
    await this.deps.renameProject(input.projectId, name);
  }

  /**
   * Removes a project from Emjosh. Refuses the caller's own project, and projects with open
   * workspaces unless `includeWorkspaces`: their worktrees (and any uncommitted work in them)
   * go with the project.
   */
  async removeProject(
    caller: ControlCaller,
    input: { projectId: string; includeWorkspaces?: boolean }
  ): Promise<{ removed: boolean; reason?: string }> {
    const project = await this.requireProject(input.projectId);
    const workspaces = (
      await this.deps.listWorkspaces({ projectId: project.id, includeArchived: false })
    ).filter((workspace) => workspace.projectId === project.id);
    const taskId = await this.callerTaskId(caller);
    if (taskId && workspaces.some((workspace) => workspace.id === taskId)) {
      return { removed: false, reason: "This conversation's own project can't be removed." };
    }
    if (workspaces.length > 0 && !input.includeWorkspaces) {
      return {
        removed: false,
        reason:
          `${project.name} has ${workspaces.length} open workspace(s), which would be removed ` +
          'with their worktrees. Pass includeWorkspaces only if the user confirmed that.',
      };
    }
    await this.deps.removeProject(project.id);
    return { removed: true };
  }

  private async requireProject(projectId: string): Promise<ControlProject> {
    const project = (await this.deps.listProjects()).find((p) => p.id === projectId);
    if (!project) throw new Error(`Project '${projectId}' was not found.`);
    return project;
  }

  async listWorkspaces(filter: {
    projectId?: string;
    includeArchived?: boolean;
  }): Promise<ControlWorkspace[]> {
    const rows = await this.deps.listWorkspaces({
      projectId: filter.projectId,
      includeArchived: filter.includeArchived ?? false,
    });
    const pullRequests = new Map<string, Promise<ControlPullRequest | null>>();
    const reviews = new Map<string, Promise<ControlReviews | undefined>>();
    const activity = await this.initiativeActivity(rows);
    const workspaces = await Promise.all(
      rows.map(async (row) => {
        const latest = row.initiativeId ? activity.get(row.initiativeId)?.get(row.id) : undefined;
        return {
          ...row,
          link: workspaceChip(row.id, row.name, row.label),
          pullRequest: await this.pullRequestOf(row, pullRequests),
          ...(await this.reviewsOf(row, reviews).then((found) =>
            found ? { reviews: found } : {}
          )),
          ...(latest && { initiativeActivity: latest }),
        };
      })
    );
    const orders = await this.dependencyOrders(pullRequests).catch(() => new Map());
    return workspaces.map((workspace) => {
      const order = orders.get(workspace.id);
      return order ? { ...workspace, dependencyOrder: order } : workspace;
    });
  }

  private reviewsOf(
    row: { id: string; projectId: string; branch: string | null },
    cache: Map<string, Promise<ControlReviews | undefined>>
  ): Promise<ControlReviews | undefined> {
    let pending = cache.get(row.id);
    if (!pending) {
      pending =
        row.branch && this.deps.reviewsForBranch
          ? this.deps
              .reviewsForBranch(row.projectId, row.branch)
              .then((found): ControlReviews | undefined =>
                found.length === 0
                  ? undefined
                  : {
                      github: found.filter((review) => review.provider === 'github'),
                      gitlab: found.filter((review) => review.provider === 'gitlab'),
                    }
              )
              .catch(() => undefined)
          : Promise.resolve(undefined);
      cache.set(row.id, pending);
    }
    return pending;
  }

  private pullRequestOf(
    row: { id: string; projectId: string; branch: string | null },
    cache: Map<string, Promise<ControlPullRequest | null>>
  ): Promise<ControlPullRequest | null> {
    let pending = cache.get(row.id);
    if (!pending) {
      pending = row.branch
        ? this.deps.pullRequestForBranch(row.projectId, row.branch).catch(() => null)
        : Promise.resolve(null);
      cache.set(row.id, pending);
    }
    return pending;
  }

  /**
   * Why a workspace looks done, so depending on it no longer makes sense: marked done, its PR
   * merged, or its branch merged into the base branch. Null when it doesn't.
   */
  private async looksDone(
    row: Omit<ControlWorkspace, 'pullRequest'>,
    pullRequests: Map<string, Promise<ControlPullRequest | null>>
  ): Promise<string | null> {
    if (row.markedDone) return 'marked done';
    const pr = await this.pullRequestOf(row, pullRequests);
    if (pr?.state === 'merged') return pr.number ? `PR #${pr.number} merged` : 'its PR merged';
    const base = await this.deps.branchMergedInto?.(row.id).catch(() => null);
    return base ? `branch merged into ${base}` : null;
  }

  private checking: Promise<Map<string, WorkspaceDependencyOrder>> | null = null;

  /**
   * The dependency order of every workspace in an initiative with dependencies, keyed by
   * workspace id. Tells each initiative's lead (once per dependency) when a workspace depends on
   * one that looks done, so the lead can drop the dependency; it is not dropped automatically.
   */
  checkDependencies(): Promise<Map<string, WorkspaceDependencyOrder>> {
    return this.dependencyOrders(new Map());
  }

  private dependencyOrders(
    pullRequests: Map<string, Promise<ControlPullRequest | null>>
  ): Promise<Map<string, WorkspaceDependencyOrder>> {
    // One check at a time, so a dependency that looks done is announced once.
    this.checking ??= this.computeDependencyOrders(pullRequests).finally(() => {
      this.checking = null;
    });
    return this.checking;
  }

  private async computeDependencyOrders(
    pullRequests: Map<string, Promise<ControlPullRequest | null>>
  ): Promise<Map<string, WorkspaceDependencyOrder>> {
    const result = new Map<string, WorkspaceDependencyOrder>();
    const initiatives = this.deps.initiatives;
    if (!initiatives) return result;
    const active = await this.deps.listWorkspaces({ includeArchived: false });
    const byId = new Map(active.map((row) => [row.id, row]));
    const contains = this.containmentCheck();
    await this.announceContainedWorkspaces(active, contains);

    const declared = await initiatives.dependencies();
    if (declared.length === 0) return result;
    const dependencies = await this.dropContainedDependencies(declared, byId, contains);
    if (dependencies.length === 0) return result;
    const doneReasons = new Map<string, string | null>();
    for (const id of new Set(dependencies.map((d) => d.dependsOnTaskId))) {
      const row = byId.get(id);
      doneReasons.set(id, row ? await this.looksDone(row, pullRequests) : null);
    }

    for (const initiativeId of new Set(dependencies.map((d) => d.initiativeId))) {
      const edges = dependencies.filter((d) => d.initiativeId === initiativeId);
      const members = active.filter((row) => row.initiativeId === initiativeId);
      const order = dependencyOrder(
        members.map((row) => row.id),
        edges
      );
      const linked = new Set(edges.flatMap((edge) => [edge.taskId, edge.dependsOnTaskId]));
      // Only workspaces that are part of a dependency get an order; the rest are unaffected.
      for (const member of members.filter((row) => linked.has(row.id))) {
        const dependsOn = edges
          .filter((edge) => edge.taskId === member.id)
          .map((edge) => ({
            workspaceId: edge.dependsOnTaskId,
            name: byId.get(edge.dependsOnTaskId)?.name ?? edge.dependsOnTaskId,
            looksDone: doneReasons.get(edge.dependsOnTaskId) ?? null,
          }));
        result.set(member.id, {
          rank: order.ranks.get(member.id) ?? null,
          ...(order.inCycle.has(member.id) ? { inCycle: true as const } : {}),
          dependsOn,
          waitingOn: dependsOn.filter((d) => !d.looksDone).map((d) => d.workspaceId),
        });
      }
      await this.announceDoneDependencies(initiativeId, edges, byId, doneReasons);
    }
    return result;
  }

  /**
   * Drops dependencies whose workspace's branch already contains the dependency's work (it
   * rebased onto it or merged it in): waiting on it means nothing any more. Unlike "looks done",
   * this is unambiguous, so the lead is only told. Returns the remaining dependencies.
   */
  private async dropContainedDependencies<
    T extends InitiativeDependency & { initiativeId: string },
  >(
    dependencies: T[],
    byId: Map<string, { name: string; label?: string }>,
    contains: (holderId: string, heldId: string) => Promise<boolean>
  ): Promise<T[]> {
    const initiatives = this.requireInitiatives();
    const kept: T[] = [];
    for (const edge of dependencies) {
      if (!(await contains(edge.taskId, edge.dependsOnTaskId))) {
        kept.push(edge);
        continue;
      }
      await initiatives.removeDependency(edge);
      const name = (id: string) => refOf(byId, id);
      const leadTaskId = (await initiatives.get(edge.initiativeId))?.leadTaskId ?? null;
      await initiatives.post({
        initiativeId: edge.initiativeId,
        fromTaskId: null,
        toTaskId: leadTaskId,
        kind: 'event',
        body:
          `Dropped the dependency of ${name(edge.taskId)} on ${name(edge.dependsOnTaskId)}: ` +
          `its branch already contains ${name(edge.dependsOnTaskId)}'s work.`,
      });
    }
    return kept;
  }

  /**
   * Whether one workspace's branch contains another's work (it rebased onto it or merged it
   * in), for one check: each workspace's tip is read once. A branch without work of its own is
   * contained in every later one, so it never counts.
   */
  private containmentCheck(): (holderId: string, heldId: string) => Promise<boolean> {
    const { workspaceTip, isAncestor } = this.deps;
    if (!workspaceTip || !isAncestor) return async () => false;
    const tips = new Map<string, Promise<WorkspaceTip | null>>();
    const tipOf = (id: string) => {
      let tip = tips.get(id);
      if (!tip) {
        tip = workspaceTip(id).catch(() => null);
        tips.set(id, tip);
      }
      return tip;
    };
    return async (holderId, heldId) => {
      const [holder, held] = await Promise.all([tipOf(holderId), tipOf(heldId)]);
      if (!holder || !held?.workedOn || holder.projectId !== held.projectId) return false;
      // Mid-rebase (or detached) HEAD is wherever git happens to be, not the branch's tip.
      if (holder.unsettled || held.unsettled) return false;
      return isAncestor(holder.path, held.sha, holder.sha).catch(() => false);
    };
  }

  /**
   * Tells each initiative's lead, once, about workspaces whose branch is contained in another
   * active workspace's of the same project, so it can fold them together (merge_workspaces).
   * A branch already merged into its base is skipped: every branch rebased on that base contains
   * it, and it looks done to the dependency check instead.
   */
  private async announceContainedWorkspaces(
    active: Omit<ControlWorkspace, 'pullRequest'>[],
    contains: (holderId: string, heldId: string) => Promise<boolean>
  ): Promise<void> {
    const initiatives = this.requireInitiatives();
    const groups = new Map<string, Omit<ControlWorkspace, 'pullRequest'>[]>();
    for (const row of active) {
      if (!row.initiativeId) continue;
      const key = `${row.initiativeId}\0${row.projectId}`;
      groups.set(key, [...(groups.get(key) ?? []), row]);
    }
    for (const rows of groups.values()) {
      if (rows.length < 2) continue;
      const initiativeId = rows[0]!.initiativeId!;
      const initiative = await initiatives.get(initiativeId);
      const members = rows.filter(
        (row) => row.id !== initiative?.leadTaskId && !this.folds.has(row.id)
      );
      const found: { from: (typeof rows)[number]; into: (typeof rows)[number] }[] = [];
      for (const from of members) {
        if (await this.mergedIntoBase(from.id)) continue;
        for (const into of members) {
          if (from.id === into.id || !(await contains(into.id, from.id))) continue;
          // Two branches on the same commit contain each other: report the pair once.
          if (from.id > into.id && (await contains(from.id, into.id))) continue;
          found.push({ from, into });
        }
      }
      if (found.length === 0) continue;
      const posted = (await initiatives.messages({ initiativeId, limit: 100_000 })).map(
        (m) => m.body
      );
      for (const { from, into } of found) {
        const body = containmentNotice(from, into);
        // Compared by the pair, so a renamed or relabelled workspace isn't announced again.
        const pair = containmentPairTag(from, into);
        if (posted.some((text) => text.endsWith(pair))) continue;
        await initiatives.post({
          initiativeId,
          fromTaskId: null,
          toTaskId: initiative?.leadTaskId ?? null,
          kind: 'attention',
          body,
        });
      }
    }
  }

  private async mergedIntoBase(workspaceId: string): Promise<boolean> {
    const base = await this.deps.branchMergedInto?.(workspaceId).catch(() => null);
    return !!base;
  }

  // ── Folding workspaces ─────────────────────────────────────────────────────

  /** Folds in progress, by the folded workspace: resolves with its agent's handoff. */
  private readonly folds = new Map<
    string,
    { intoId: string; handoff: (text: string) => void; done: Promise<void> }
  >();

  /**
   * Folds workspace `from` into `into` (whose branch already contains all of `from`'s work):
   * asks `from`'s agent for a handoff summary (falling back to its commit log and feed messages
   * if it can't answer in time), delivers it into `into`'s chat, moves `from`'s dependencies
   * and dependents onto `into`, and archives `from`. Refuses up front if `from` has uncommitted
   * changes or commits `into` lacks; the rest runs in the background and reports to the
   * initiative's lead. Only the lead (or a client outside Emjosh) may fold.
   */
  async mergeWorkspaces(
    caller: ControlCaller,
    input: { from: string; into: string }
  ): Promise<{ started: true; from: string; into: string; handoff: string }> {
    const initiatives = this.requireInitiatives();
    if (input.from === input.into) throw new Error('A workspace cannot be folded into itself.');
    if (this.folds.has(input.from)) throw new Error('That workspace is already being folded.');
    const { from, into, initiativeId } = await this.foldPair(caller, input);
    await this.assertFoldable(from, into);

    let handoff: (text: string) => void = () => {};
    const handedOff = new Promise<string>((resolve) => {
      handoff = resolve;
    });
    const fold = { intoId: into.id, handoff, done: Promise.resolve() };
    this.folds.set(from.id, fold);
    const timeoutMs = this.deps.handoffTimeoutMs ?? 10 * 60_000;
    fold.done = this.runFold({ from, into, initiativeId, handedOff, timeoutMs })
      .catch(async (error: unknown) => {
        await initiatives.post({
          initiativeId,
          fromTaskId: null,
          toTaskId: (await initiatives.get(initiativeId))?.leadTaskId ?? null,
          kind: 'attention',
          body: `Folding "${from.name}" into "${into.name}" stopped: ${errorMessage(error)}`,
        });
      })
      .finally(() => this.folds.delete(from.id));
    return {
      started: true,
      from: from.id,
      into: into.id,
      handoff:
        `Asked "${from.name}"'s agent for a handoff summary (waiting up to ` +
        `${Math.round(timeoutMs / 60_000)} min, then falling back to its commit log and feed ` +
        'messages). You get an event when the fold is done.',
    };
  }

  /** Waits for a fold in progress to finish (for tests and callers that need it settled). */
  async waitForFold(fromId: string): Promise<void> {
    await this.folds.get(fromId)?.done;
  }

  /** The folded workspace's agent hands over its context (see mergeWorkspaces). */
  async submitHandoff(caller: ControlCaller, input: { text: string }): Promise<{ ok: true }> {
    const taskId = await this.callerTaskId(caller);
    const fold = taskId ? this.folds.get(taskId) : undefined;
    if (!fold) throw new Error('No fold is waiting for a handoff from this workspace.');
    const text = input.text.trim();
    if (!text) throw new Error('The handoff needs text.');
    fold.handoff(text);
    return { ok: true };
  }

  private async foldPair(caller: ControlCaller, input: { from: string; into: string }) {
    const initiatives = this.requireInitiatives();
    const active = await this.deps.listWorkspaces({ includeArchived: false });
    const from = active.find((row) => row.id === input.from);
    const into = active.find((row) => row.id === input.into);
    if (!from || !into) {
      throw new Error(`Workspace '${from ? input.into : input.from}' is not an active workspace.`);
    }
    if (!from.initiativeId || from.initiativeId !== into.initiativeId) {
      throw new Error('Both workspaces must be in the same initiative.');
    }
    if (from.projectId !== into.projectId) {
      throw new Error('Both workspaces must be in the same project (repository).');
    }
    const initiative = await initiatives.get(from.initiativeId);
    const taskId = await this.callerTaskId(caller);
    if (taskId && taskId !== initiative?.leadTaskId) {
      throw new Error(`Only the lead of initiative "${initiative?.name}" folds its workspaces.`);
    }
    if (from.id === initiative?.leadTaskId) throw new Error("The lead can't be folded away.");
    return { from, into, initiativeId: from.initiativeId };
  }

  /** Throws unless all of `from`'s work is committed and contained in `into`'s branch. */
  private async assertFoldable(
    from: { id: string; name: string },
    into: { id: string; name: string }
  ): Promise<void> {
    const { workspaceTip, isAncestor, uncommittedChanges } = this.deps;
    if (!workspaceTip || !isAncestor || !uncommittedChanges) {
      throw new Error('Folding workspaces is not available.');
    }
    const [fromTip, intoTip] = await Promise.all([workspaceTip(from.id), workspaceTip(into.id)]);
    if (!fromTip || !intoTip) {
      throw new Error('Both workspaces need a local worktree to compare their branches.');
    }
    for (const [workspace, tip] of [
      [from, fromTip],
      [into, intoTip],
    ] as const) {
      if (tip.unsettled) {
        throw new Error(
          `"${workspace.name}" is ${tip.unsettled}; wait until its branch is checked out normally.`
        );
      }
    }
    const changes = await uncommittedChanges(from.id);
    if (changes.length > 0) {
      throw new Error(
        `"${from.name}" has ${changes.length} uncommitted change(s); commit or discard them ` +
          `first:\n${changes.slice(0, 10).join('\n')}`
      );
    }
    if (!(await isAncestor(intoTip.path, fromTip.sha, intoTip.sha))) {
      throw new Error(
        `"${from.name}" has commits that "${into.name}"'s branch doesn't contain; merge or ` +
          'rebase them in first.'
      );
    }
  }

  private async runFold(input: {
    from: Omit<ControlWorkspace, 'pullRequest'>;
    into: Omit<ControlWorkspace, 'pullRequest'>;
    initiativeId: string;
    handedOff: Promise<string>;
    timeoutMs: number;
  }): Promise<void> {
    const { from, into, initiativeId } = input;
    const initiatives = this.requireInitiatives();
    const asked =
      (await this.deps
        .sendToWorkspaceChat?.(from.id, handoffRequest(from.name, into.name))
        .catch(() => false)) ?? false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const fromAgent = asked
      ? await Promise.race([
          input.handedOff,
          new Promise<null>((resolve) => {
            timer = setTimeout(() => resolve(null), input.timeoutMs);
          }),
        ])
      : null;
    clearTimeout(timer);
    const summary = fromAgent ?? (await this.fallbackHandoff(from, initiativeId));
    const source = fromAgent
      ? 'written by its agent'
      : asked
        ? "built from its commits and feed messages; its agent didn't answer in time"
        : 'built from its commits and feed messages; it has no agent chat to ask';

    // The agent may have changed things while answering.
    await this.assertFoldable(from, into);
    const delivered =
      (await this.deps
        .sendToWorkspaceChat?.(
          into.id,
          `[Handoff from workspace "${from.name}", folded into this one by the initiative lead. ` +
            `Its branch is already part of yours; this is its context (${source}). Read it ` +
            `and carry on with your work.]\n\n${summary}`
        )
        .catch(() => false)) ?? false;
    const { skipped } = await initiatives.moveDependencies(from.id, into.id);
    const fromName = labelledName(from.name, from.label, from.id);
    const intoName = labelledName(into.name, into.label, into.id);
    await this.deps.archiveWorkspace(from.projectId, from.id);
    await initiatives.post({
      initiativeId,
      fromTaskId: null,
      toTaskId: (await initiatives.get(initiativeId))?.leadTaskId ?? null,
      kind: 'event',
      body:
        `Folded ${fromName} into ${intoName} and archived ${fromName}. Handoff summary ` +
        `(${source}) ${delivered ? `delivered to ${intoName}` : `could not be delivered to ${intoName}'s chat`}.` +
        (skipped.length > 0
          ? ` Dependencies not moved (would form a cycle): ${skipped.join('; ')}.`
          : '') +
        `\n\n${summary}`,
    });
  }

  private async fallbackHandoff(
    from: { id: string; name: string },
    initiativeId: string
  ): Promise<string> {
    const commits = (await this.deps.commitLog?.(from.id).catch(() => [])) ?? [];
    const posts = (await this.requireInitiatives().messages({ initiativeId, limit: 100_000 }))
      .filter((message) => message.fromTaskId === from.id && !isInitiativeEvent(message.kind))
      .slice(-5);
    return [
      `Commits on "${from.name}" (newest first):`,
      ...(commits.length > 0 ? commits.slice(0, 30).map((line) => `- ${line}`) : ['- none found']),
      '',
      `Its last messages to the initiative:`,
      ...(posts.length > 0 ? posts.map((m) => `- ${m.body.replace(/\s+/g, ' ')}`) : ['- none']),
    ].join('\n');
  }

  private async announceDoneDependencies(
    initiativeId: string,
    edges: InitiativeDependency[],
    byId: Map<string, { name: string; label?: string }>,
    doneReasons: Map<string, string | null>
  ): Promise<void> {
    const initiatives = this.requireInitiatives();
    let leadTaskId: string | null | undefined;
    for (const edge of edges) {
      const reason = doneReasons.get(edge.dependsOnTaskId) ?? null;
      if (reason === edge.doneNotice) continue;
      await initiatives.setDependencyDoneNotice(edge, reason);
      // Only newly done dependencies are announced; one that stopped looking done is re-armed.
      if (!reason || edge.doneNotice) continue;
      leadTaskId ??= (await initiatives.get(initiativeId))?.leadTaskId ?? null;
      const name = (id: string) => refOf(byId, id);
      await initiatives.post({
        initiativeId,
        fromTaskId: null,
        toTaskId: leadTaskId,
        kind: 'attention',
        body:
          `Workspace ${name(edge.taskId)} depends on ${name(edge.dependsOnTaskId)}, which ` +
          `looks done (${reason}). If so, drop the dependency with set_workspace_dependencies.`,
      });
    }
  }

  /**
   * Replaces what a workspace depends on (workspaces of its initiative that should land first);
   * an empty list removes them. Only the initiative's lead (or a client outside Emjosh) may.
   */
  async setWorkspaceDependencies(
    caller: ControlCaller,
    input: { workspaceId: string; dependsOn: string[] }
  ): Promise<ControlWorkspace> {
    const initiatives = this.requireInitiatives();
    const initiative = await initiatives.initiativeOfTask(input.workspaceId);
    if (!initiative) throw new Error(`Workspace '${input.workspaceId}' is not in an initiative.`);
    const taskId = await this.callerTaskId(caller);
    if (taskId && taskId !== initiative.leadTaskId) {
      throw new Error(`Only the lead of initiative "${initiative.name}" sets its dependencies.`);
    }
    await initiatives.setDependencies(input.workspaceId, input.dependsOn);
    return this.requireWorkspace(input.workspaceId);
  }

  /**
   * Marks a workspace done (or not): workspaces depending on it are flagged and the lead told.
   * The initiative's lead may mark any of its workspaces; a workspace may mark itself.
   */
  async markWorkspaceDone(
    caller: ControlCaller,
    input: { workspaceId: string; done: boolean }
  ): Promise<ControlWorkspace> {
    if (!this.deps.setWorkspaceDone) throw new Error('Marking workspaces done is not available.');
    const taskId = await this.callerTaskId(caller);
    if (taskId && taskId !== input.workspaceId) {
      const initiative = await this.deps.initiatives?.initiativeOfTask(input.workspaceId);
      if (!initiative || initiative.leadTaskId !== taskId) {
        throw new Error('Only the workspace itself or its initiative lead can mark it done.');
      }
    }
    await this.deps.setWorkspaceDone(input.workspaceId, input.done);
    return this.requireWorkspace(input.workspaceId);
  }

  private async requireWorkspace(workspaceId: string): Promise<ControlWorkspace> {
    const workspace = (await this.listWorkspaces({ includeArchived: true })).find(
      (candidate) => candidate.id === workspaceId
    );
    if (!workspace) throw new Error(`Workspace '${workspaceId}' was not found.`);
    return workspace;
  }

  private async initiativeActivity(
    rows: { initiativeId: string | null }[]
  ): Promise<Map<string, Map<string, ControlInitiativeActivity>>> {
    const activity = this.deps.initiatives?.activity?.bind(this.deps.initiatives);
    const ids = [...new Set(rows.flatMap((row) => (row.initiativeId ? [row.initiativeId] : [])))];
    if (!activity || ids.length === 0) return new Map();
    return new Map(await Promise.all(ids.map(async (id) => [id, await activity(id)] as const)));
  }

  async currentWorkspace(
    caller: ControlCaller
  ): Promise<(ControlWorkspace & { initiative: Initiative | null; isLead: boolean }) | null> {
    const taskId = await this.callerTaskId(caller);
    if (!taskId) return null;
    const all = await this.listWorkspaces({ includeArchived: true });
    const workspace = all.find((candidate) => candidate.id === taskId);
    if (!workspace) return null;
    const initiative = workspace.initiativeId
      ? ((await this.deps.initiatives?.get(workspace.initiativeId)) ?? null)
      : null;
    return { ...workspace, initiative, isLead: initiative?.leadTaskId === taskId };
  }

  /** Archives workspaces (reversible); never the caller's own. */
  async archiveWorkspaces(
    caller: ControlCaller,
    workspaceIds: string[]
  ): Promise<{ archived: string[]; skipped: { id: string; reason: string }[] }> {
    const context = caller.conversationId
      ? await this.deps.callerContext(caller.conversationId)
      : null;
    const byId = new Map(
      (await this.deps.listWorkspaces({ includeArchived: true })).map((w) => [w.id, w])
    );
    const archived: { id: string; name: string }[] = [];
    const skipped: { id: string; reason: string }[] = [];
    for (const id of new Set(workspaceIds)) {
      const workspace = byId.get(id);
      if (!workspace) skipped.push({ id, reason: 'not found' });
      else if (id === context?.taskId) skipped.push({ id, reason: 'is the calling workspace' });
      else if (workspace.archived) skipped.push({ id, reason: 'already archived' });
      else {
        await this.deps.archiveWorkspace(workspace.projectId, id);
        archived.push({ id, name: workspace.name });
      }
    }
    if (archived.length > 0) this.deps.onArchived?.(caller, archived);
    return { archived: archived.map((workspace) => workspace.id), skipped };
  }

  /** Workspaces whose agent asked to be archived once its current turn is over. */
  private readonly selfArchiving = new Map<string, { caller: ControlCaller; at: number }>();

  /** Archives the caller's own workspace when its turn ends; see {@link finishSelfArchive}. */
  async requestSelfArchive(caller: ControlCaller): Promise<{ archivesWhenThisTurnEnds: true }> {
    const workspace = await this.currentWorkspace(caller);
    if (!workspace) throw new Error('This agent is not running in an Emjosh workspace.');
    const at = Date.now();
    const activity = await this.deps.workspaceActivity?.(workspace.id);
    const own = activity?.conversations.find((chat) => chat.id === caller.conversationId);
    // Without the input time there is no telling whether the user has since followed up.
    if (!activity || own?.lastInputAt == null) {
      throw new Error('Only a chat agent can archive its own workspace.');
    }
    if (activity.conversations.some((chat) => chat !== own && isBusy(chat.status))) {
      throw new Error('Another agent in this workspace is still busy.');
    }
    const refusal = await this.selfArchiveRefusal(workspace.id, workspace, activity);
    if (refusal) throw new Error(refusal);
    this.selfArchiving.set(workspace.id, { caller, at });
    return { archivesWhenThisTurnEnds: true };
  }

  /** Forgets a request to be archived, e.g. when the turn failed. */
  cancelSelfArchive(taskId: string): void {
    this.selfArchiving.delete(taskId);
  }

  /**
   * Archives a workspace that asked to be, shortly after the asking conversation's turn ended. The
   * request is dropped if anything followed up: input sent since (steered, queued, or after a
   * cancelled turn), an agent busy again, or a pin or new initiative member.
   */
  async finishSelfArchive(taskId: string, conversationId: string): Promise<boolean> {
    const request = this.selfArchiving.get(taskId);
    if (request?.caller.conversationId !== conversationId) return false;
    this.selfArchiving.delete(taskId);
    const workspace = (await this.deps.listWorkspaces({ includeArchived: false })).find(
      (w) => w.id === taskId
    );
    const activity = await this.deps.workspaceActivity?.(taskId);
    if (!workspace || !activity) return false;
    const followedUp = activity.conversations.some(
      (chat) => isBusy(chat.status) || (chat.lastInputAt ?? 0) > request.at
    );
    const initiative = workspace.initiativeId
      ? await this.deps.initiatives?.get(workspace.initiativeId)
      : null;
    const isLead = initiative?.leadTaskId === taskId;
    if (followedUp || (await this.selfArchiveRefusal(taskId, { ...workspace, isLead }, activity))) {
      return false;
    }
    await this.deps.archiveWorkspace(workspace.projectId, taskId);
    this.deps.onArchived?.(request.caller, [{ id: taskId, name: workspace.name }]);
    return true;
  }

  private async selfArchiveRefusal(
    taskId: string,
    workspace: { initiativeId: string | null; isLead: boolean },
    activity: WorkspaceActivity
  ): Promise<string | null> {
    if (activity.pinned) {
      return 'The user pinned this workspace, so it stays until they archive it.';
    }
    if (!workspace.isLead) return null;
    const open = await this.deps.listWorkspaces({ includeArchived: false });
    return open.some((w) => w.id !== taskId && w.initiativeId === workspace.initiativeId)
      ? 'This workspace leads an initiative that still has open workspaces.'
      : null;
  }

  /** Brings archived workspaces back. */
  async unarchiveWorkspaces(
    workspaceIds: string[]
  ): Promise<{ unarchived: string[]; skipped: { id: string; reason: string }[] }> {
    const byId = new Map(
      (await this.deps.listWorkspaces({ includeArchived: true })).map((w) => [w.id, w])
    );
    const unarchived: string[] = [];
    const skipped: { id: string; reason: string }[] = [];
    for (const id of new Set(workspaceIds)) {
      const workspace = byId.get(id);
      if (!workspace) skipped.push({ id, reason: 'not found' });
      else if (!workspace.archived) skipped.push({ id, reason: 'not archived' });
      else {
        await this.deps.restoreWorkspace(workspace.projectId, id);
        unarchived.push(id);
      }
    }
    return { unarchived, skipped };
  }

  appApi(): AppApi {
    if (!this.deps.appApi) throw new Error('The app API is not available.');
    return this.deps.appApi;
  }

  /**
   * Names the caller's workspace after its work. Only replaces the generated placeholder
   * name, unless `override` (the user asked, or the work pivoted), so names stick.
   */
  async renameWorkspace(
    caller: ControlCaller,
    input: { name: string; override?: boolean }
  ): Promise<{ renamed: boolean; name: string; reason?: string }> {
    const taskId = await this.callerTaskId(caller);
    if (!taskId) throw new Error('Only an agent running in an Emjosh workspace can rename it.');
    const all = await this.deps.listWorkspaces({ includeArchived: true });
    const workspace = all.find((candidate) => candidate.id === taskId);
    if (!workspace) throw new Error('The calling workspace was not found.');
    if (!input.override && !isRandomTaskName(workspace.name)) {
      return {
        renamed: false,
        name: workspace.name,
        reason:
          'The workspace already has a name. Keep it for follow-ups; override only if the user ' +
          'asks or the work pivoted to something unrelated.',
      };
    }
    const siblings = all
      .filter((other) => other.projectId === workspace.projectId && other.id !== taskId)
      .map((other) => other.name);
    const name = ensureUniqueTaskDisplayName(humanizeSlug(input.name), siblings);
    if (!name) throw new Error('The name has no usable characters.');
    if (name !== workspace.name) await this.deps.renameWorkspace(workspace.projectId, taskId, name);
    return { renamed: true, name };
  }

  async createWorkspace(
    caller: ControlCaller,
    input: CreateWorkspaceInput & { pushBranch?: boolean }
  ) {
    const context = caller.conversationId
      ? await this.deps.callerContext(caller.conversationId)
      : null;
    const provider = input.provider ?? context?.provider;
    const { label: _label, options: requested, ...workspaceInput } = input;
    // A bad initiative or label has to fail before the workspace exists: an error afterwards
    // makes the caller retry and start a second one.
    if (input.initiativeId) {
      await this.requireInitiatives().assertCanJoin(input.initiativeId, input.label);
    }
    // The new agent runs like the caller's (the same permission mode, above all), as far as
    // they run the same agent; whatever the caller asks for explicitly wins.
    const inherited = context?.options && provider === context.provider ? context.options : {};
    const options = { ...inherited, ...requested };
    const created = await this.deps.createWorkspace({
      ...workspaceInput,
      provider,
      ...(Object.keys(options).length > 0 && { options }),
      ...(context?.accountId && provider === context.provider
        ? { inheritedAccountId: context.accountId }
        : {}),
    });
    if (input.initiativeId) {
      const initiatives = this.requireInitiatives();
      try {
        await initiatives.setTaskInitiative([created.id], input.initiativeId, {
          ...(input.label !== undefined && { label: input.label }),
        });
        const label = (await initiatives.get(input.initiativeId))?.labels[created.id];
        await initiatives.post({
          initiativeId: input.initiativeId,
          fromTaskId: context?.taskId ?? null,
          kind: 'event',
          body: `${workspaceRef(created.name, label, created.id)} was created${input.prompt ? ' and given a first task' : ''}.`,
        });
        return {
          ...created,
          ...(label && { label }),
          link: workspaceChip(created.id, created.name, label),
        };
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        throw new Error(
          `Workspace "${created.name}" (${created.id}) was created, but adding it to the initiative failed: ${reason} It is running: do not create it again; fix the problem and add it with add_to_initiative.`
        );
      }
    }
    return created;
  }

  // ── Initiatives ────────────────────────────────────────────────────────────

  listInitiatives(): Promise<Initiative[]> {
    return this.requireInitiatives().list();
  }

  /**
   * Creates an initiative holding the given workspaces, plus the caller's unless excluded, and
   * its lead: the given workspace, or else a new workspace started with the goal, whose only
   * job is orchestrating the others.
   */
  async createInitiative(
    caller: ControlCaller,
    input: {
      name: string;
      goal?: string;
      leadWorkspaceId?: string;
      leadProjectId?: string;
      workspaceIds?: string[];
      includeCallingWorkspace?: boolean;
      pushMessages?: boolean;
    }
  ): Promise<{ initiative: Initiative; lead: { id: string; name: string; created: boolean } }> {
    const initiatives = this.requireInitiatives();
    const context = caller.conversationId
      ? await this.deps.callerContext(caller.conversationId)
      : null;
    const taskId = context?.taskId ?? null;
    const all = await this.deps.listWorkspaces({ includeArchived: false });
    const callerWorkspace = taskId ? all.find((workspace) => workspace.id === taskId) : undefined;
    const existingLead = input.leadWorkspaceId
      ? all.find((workspace) => workspace.id === input.leadWorkspaceId)
      : undefined;
    if (input.leadWorkspaceId && !existingLead) {
      throw new Error(`Workspace '${input.leadWorkspaceId}' was not found.`);
    }
    const leadProjectId = input.leadProjectId ?? callerWorkspace?.projectId;
    if (!existingLead && !leadProjectId) {
      throw new Error('Pass leadProjectId (the project to start the lead workspace in).');
    }
    if (!existingLead && !input.goal?.trim()) {
      throw new Error("Pass the goal: it is the new lead workspace's first prompt.");
    }

    const initiative = await initiatives.create(input.name);
    // An agent creates an initiative to coordinate, which needs messages to reach the others'
    // chats; without delivery they only see messages they go looking for.
    await initiatives.update(initiative.id, { pushMessages: input.pushMessages ?? true });
    const members = [
      ...(input.includeCallingWorkspace !== false && taskId ? [taskId] : []),
      ...(input.workspaceIds ?? []),
    ];
    // The lead joins through setLead, without a label.
    const labelled = [...new Set(members)].filter((id) => id !== existingLead?.id);
    if (labelled.length > 0) await initiatives.setTaskInitiative(labelled, initiative.id);

    const lead = existingLead
      ? { id: existingLead.id, name: existingLead.name, created: false }
      : {
          ...(await this.createWorkspace(caller, {
            projectId: leadProjectId!,
            name: `${initiative.name} lead`,
            prompt: leadPrompt({
              initiative,
              goal: input.goal!.trim(),
              requester:
                callerWorkspace && members.includes(callerWorkspace.id)
                  ? { id: callerWorkspace.id, name: callerWorkspace.name }
                  : null,
            }),
            initiativeId: initiative.id,
            label: null,
            // The lead doesn't change code, so its branch has nothing to publish.
            pushBranch: false,
          })),
          created: true,
        };
    await initiatives.setLead(initiative.id, lead.id);
    return {
      initiative: (await initiatives.get(initiative.id)) ?? initiative,
      lead: { id: lead.id, name: lead.name, created: lead.created },
    };
  }

  /** Makes a workspace of the caller's initiative (or the given one) its lead. */
  async setInitiativeLead(
    caller: ControlCaller,
    input: { workspaceId: string; initiativeId?: string }
  ): Promise<Initiative> {
    const { initiativeId } = await this.messagingScope(caller, input.initiativeId);
    const initiatives = this.requireInitiatives();
    await initiatives.setLead(initiativeId, input.workspaceId);
    const initiative = await initiatives.get(initiativeId);
    if (!initiative) throw new Error(`Initiative '${initiativeId}' was not found.`);
    return initiative;
  }

  /** Moves workspaces into an initiative; each gets the next free label unless one is given. */
  async addToInitiative(input: {
    initiativeId: string;
    workspaceIds: string[];
    label?: string | null;
  }) {
    await this.requireInitiatives().setTaskInitiative(input.workspaceIds, input.initiativeId, {
      ...(input.label !== undefined && { label: input.label }),
    });
    return this.requireInitiatives().get(input.initiativeId);
  }

  /**
   * Sets or (with null) clears a workspace's label in its initiative. Only the initiative's lead
   * (or a client outside Emjosh) may. Labels are unique and never reused within an initiative.
   */
  async setWorkspaceLabel(
    caller: ControlCaller,
    input: { workspaceId: string; label: string | null }
  ): Promise<{ workspaceId: string; label: string | null }> {
    const initiatives = this.requireInitiatives();
    const initiative = await initiatives.initiativeOfTask(input.workspaceId);
    if (!initiative) throw new Error(`Workspace '${input.workspaceId}' is not in an initiative.`);
    const taskId = await this.callerTaskId(caller);
    if (taskId && taskId !== initiative.leadTaskId) {
      throw new Error(`Only the lead of initiative "${initiative.name}" sets labels.`);
    }
    const label = input.label?.trim() ? normalizeLabel(input.label) : null;
    await initiatives.setLabel(input.workspaceId, label);
    return { workspaceId: input.workspaceId, label };
  }

  async removeFromInitiative(input: { workspaceIds: string[] }) {
    await this.requireInitiatives().setTaskInitiative(input.workspaceIds, null);
    return { removed: input.workspaceIds };
  }

  /**
   * Posts to the caller's initiative (or the given one), to everyone or one workspace. `kind`
   * decides whether it wakes the recipients (see messageWakesTask); without one, a message to the
   * lead wakes it and a broadcast stays quiet.
   */
  async postMessage(
    caller: ControlCaller,
    input: {
      text: string;
      toWorkspaceId?: string;
      initiativeId?: string;
      kind?: InitiativeMessageKind;
    }
  ): Promise<InitiativeMessage> {
    const { initiativeId, taskId } = await this.messagingScope(caller, input.initiativeId);
    // Delivery skips archived workspaces silently, so refuse here to tell the sender.
    if (input.toWorkspaceId) {
      this.assertNotArchived(await this.requireWorkspace(input.toWorkspaceId));
    }
    return this.requireInitiatives().post({
      initiativeId,
      fromTaskId: taskId,
      toTaskId: input.toWorkspaceId ?? null,
      kind: input.kind,
      body: input.text,
    });
  }

  /**
   * Changes what the calling workspace listens to in its initiative: broadcasts ('messages') or
   * status events ('events'), from the given workspaces or, when none are given, from all.
   * Messages addressed to it always arrive.
   */
  async setSubscription(
    caller: ControlCaller,
    input: {
      subscribe: boolean;
      topic: InitiativeSubscription['topic'];
      fromWorkspaceIds?: string[];
      initiativeId?: string;
    }
  ): Promise<{ initiativeId: string; subscriptions: InitiativeSubscription[] }> {
    const { initiativeId, taskId } = await this.messagingScope(caller, input.initiativeId);
    if (!taskId) throw new Error('Only a workspace in the initiative can subscribe.');
    const change = {
      initiativeId,
      taskId,
      topic: input.topic,
      sourceTaskIds: input.fromWorkspaceIds,
    };
    const initiatives = this.requireInitiatives();
    const subscriptions = input.subscribe
      ? await initiatives.subscribe(change)
      : await initiatives.unsubscribe(change);
    return { initiativeId, subscriptions };
  }

  async listSubscriptions(
    caller: ControlCaller,
    input: { initiativeId?: string } = {}
  ): Promise<{
    initiativeId: string;
    leadWorkspaceId: string | null;
    builtIn: string;
    subscriptions: InitiativeSubscription[];
  }> {
    const { initiativeId, taskId } = await this.messagingScope(caller, input.initiativeId);
    if (!taskId) throw new Error('Only a workspace in the initiative has subscriptions.');
    const initiatives = this.requireInitiatives();
    const leadWorkspaceId = (await initiatives.get(initiativeId))?.leadTaskId ?? null;
    return {
      initiativeId,
      leadWorkspaceId,
      builtIn:
        leadWorkspaceId === taskId
          ? 'You lead this initiative: you receive every message and status event in it.'
          : "Messages addressed to you, the user's posts" +
            (leadWorkspaceId ? ", and the lead's broadcasts." : '.'),
      subscriptions: await initiatives.subscriptions(initiativeId, taskId),
    };
  }

  /** Turns delivery of the initiative's messages into its workspaces' chats on or off. */
  async setMessageDelivery(
    caller: ControlCaller,
    input: { enabled: boolean; initiativeId?: string }
  ): Promise<Initiative> {
    const { initiativeId } = await this.messagingScope(caller, input.initiativeId);
    const initiatives = this.requireInitiatives();
    await initiatives.update(initiativeId, { pushMessages: input.enabled });
    const initiative = await initiatives.get(initiativeId);
    if (!initiative) throw new Error(`Initiative '${initiativeId}' was not found.`);
    return initiative;
  }

  /** Messages for the caller: to it or everyone, not its own; only newer than `afterId`. */
  async readMessages(
    caller: ControlCaller,
    input: { initiativeId?: string; afterId?: string }
  ): Promise<InitiativeMessage[]> {
    const { initiativeId, taskId } = await this.messagingScope(caller, input.initiativeId);
    return this.requireInitiatives().messages({
      initiativeId,
      forTaskId: taskId ?? undefined,
      afterId: input.afterId,
    });
  }

  async waitForMessages(
    caller: ControlCaller,
    input: { initiativeId?: string; afterId?: string; timeoutSeconds?: number }
  ): Promise<InitiativeMessage[]> {
    const { initiativeId, taskId } = await this.messagingScope(caller, input.initiativeId);
    const seconds = Math.min(Math.max(input.timeoutSeconds ?? 60, 1), MAX_WAIT_SECONDS);
    return this.requireInitiatives().waitForMessages(
      { initiativeId, forTaskId: taskId ?? undefined, afterId: input.afterId },
      seconds * 1000
    );
  }

  /** The browser pages of the caller's workspace (a shared scope for callers outside one). */
  async agentBrowser(caller: ControlCaller): Promise<{ scope: string; port: AgentBrowserPort }> {
    const port = this.deps.browser;
    if (!port) throw new Error('The agent browser is not available.');
    return { scope: (await this.callerTaskId(caller)) ?? 'external', port };
  }

  private requireConversations(): WorkspaceConversations {
    if (!this.deps.conversations) throw new Error('Workspace chats are not available.');
    return this.deps.conversations;
  }

  /** The workspace an operation means: the one named, else the caller's own. */
  private async targetWorkspace(
    caller: ControlCaller,
    workspaceId: string | undefined
  ): Promise<{ workspace: ControlWorkspace; isSelf: boolean }> {
    const callerTask = await this.callerTaskId(caller);
    const id = workspaceId ?? callerTask;
    if (!id) throw new Error('Pass a workspaceId: this caller is not in a workspace.');
    return { workspace: await this.requireWorkspace(id), isSelf: id === callerTask };
  }

  /** Which of a request's events reach a workspace's agent; `on` left out means the defaults. */
  async watchPullRequest(
    caller: ControlCaller,
    input: { url: string; on?: ChangeKind[]; ignoreActors?: string[]; workspaceId?: string }
  ) {
    const { workspace } = await this.targetWorkspace(caller, input.workspaceId);
    this.assertNotArchived(workspace);
    const watch = prWatchSchema.parse({
      url: input.url,
      on: input.on ?? [...DEFAULT_WATCH_KINDS],
      ...(input.ignoreActors && { ignoreActors: input.ignoreActors }),
    });
    return this.changeWatches(workspace.id, (watches) => [
      ...watches.filter((candidate) => candidate.url !== watch.url),
      watch,
    ]);
  }

  async unwatchPullRequest(caller: ControlCaller, input: { url: string; workspaceId?: string }) {
    const { workspace } = await this.targetWorkspace(caller, input.workspaceId);
    return this.changeWatches(workspace.id, (watches) =>
      watches.filter((candidate) => candidate.url !== input.url)
    );
  }

  private async changeWatches(workspaceId: string, change: (watches: PrWatch[]) => PrWatch[]) {
    const port = this.deps.pullRequestWatches;
    if (!port) throw new Error('Request events are not available.');
    const watches = change(await port.get(workspaceId));
    await port.set(workspaceId, watches);
    return {
      workspaceId,
      watches,
      /** False when no event source is running, so nothing will arrive. */
      delivering: port.delivering(),
    };
  }

  /** Model, effort and permission mode (with the values on offer) of a workspace's agent chats. */
  async workspaceSettings(
    caller: ControlCaller,
    input: { workspaceId?: string; conversationId?: string }
  ) {
    const { workspace } = await this.targetWorkspace(caller, input.workspaceId);
    return {
      workspaceId: workspace.id,
      conversations: await this.requireConversations().settings(workspace.id, input.conversationId),
    };
  }

  /** Changes a workspace's model, effort or permission mode; an agent can't change its own mode. */
  async updateWorkspaceSettings(
    caller: ControlCaller,
    input: {
      workspaceId?: string;
      conversationId?: string;
      options: Record<string, string | boolean>;
      saveAsDefault?: boolean;
    }
  ) {
    const { workspace, isSelf } = await this.targetWorkspace(caller, input.workspaceId);
    this.assertNotArchived(workspace);
    return {
      workspaceId: workspace.id,
      ...(await this.requireConversations().updateSettings(workspace.id, {
        conversationId: input.conversationId,
        options: input.options,
        saveAsDefault: input.saveAsDefault,
        forbidMode: isSelf,
      })),
    };
  }

  /** An archived workspace receives nothing; unarchive it first. */
  private assertNotArchived(workspace: ControlWorkspace): void {
    if (workspace.archived) {
      throw new Error(
        `Workspace "${workspace.name}" is archived and receives nothing; unarchive_workspaces it first.`
      );
    }
  }

  /** Types a message into another workspace's chat, marked as coming from the caller. */
  async sendToWorkspace(
    caller: ControlCaller,
    input: {
      workspaceId: string;
      message: string;
      conversationId?: string;
      placement?: PromptPlacement;
    }
  ) {
    const { workspace, isSelf } = await this.targetWorkspace(caller, input.workspaceId);
    if (isSelf) throw new Error("A workspace can't message itself.");
    this.assertNotArchived(workspace);
    const callerTask = await this.callerTaskId(caller);
    const sender = callerTask
      ? (await this.deps.listWorkspaces({ includeArchived: true })).find((w) => w.id === callerTask)
      : undefined;
    const from = sender
      ? `workspace "${sender.name}", an agent working for the user`
      : 'an agent outside Emjosh that works for the user';
    return {
      workspaceId: workspace.id,
      ...(await this.requireConversations().send(workspace.id, {
        message: `[Message from ${from}, delivered by Emjosh.]\n\n${input.message}`,
        conversationId: input.conversationId,
        placement: input.placement,
      })),
    };
  }

  private requirePeers(): PeerTools {
    if (!this.deps.peers) throw new Error('Other computers are not available.');
    return this.deps.peers;
  }

  async listComputers() {
    return this.requirePeers().list();
  }

  async remoteWorkspaces(computer: string) {
    return this.requirePeers().workspaces(computer);
  }

  /** Types a message into a workspace on another computer, marked as coming from the caller's. */
  async sendToRemoteWorkspace(
    caller: ControlCaller,
    input: {
      computer: string;
      workspaceId: string;
      message: string;
      conversationId?: string;
      placement?: string;
    }
  ) {
    const callerTask = await this.callerTaskId(caller);
    const sender = callerTask
      ? (await this.deps.listWorkspaces({ includeArchived: true })).find((w) => w.id === callerTask)
      : undefined;
    const { computer, ...rest } = input;
    return this.requirePeers().send(computer, { ...rest, fromWorkspace: sender?.name });
  }

  async sendFileToComputer(input: {
    computer: string;
    localPath: string;
    remotePath?: string;
    overwrite?: boolean;
  }) {
    const { computer, ...rest } = input;
    return this.requirePeers().upload(computer, rest);
  }

  async fetchFileFromComputer(input: {
    computer: string;
    remotePath: string;
    localPath?: string;
    overwrite?: boolean;
  }) {
    const { computer, ...rest } = input;
    return this.requirePeers().download(computer, rest);
  }

  /** Types a message from a workspace on one of the user's other computers into a chat. */
  async sendFromPeer(input: {
    workspaceId: string;
    message: string;
    conversationId?: string;
    placement?: PromptPlacement;
    from: { computer: string; workspace?: string };
  }) {
    const workspace = await this.requireWorkspace(input.workspaceId);
    this.assertNotArchived(workspace);
    const who = input.from.workspace
      ? `workspace "${input.from.workspace}" on the user's computer "${input.from.computer}"`
      : `an agent on the user's computer "${input.from.computer}"`;
    return {
      workspaceId: workspace.id,
      ...(await this.requireConversations().send(workspace.id, {
        message: `[Message from ${who}, an agent working for the user, delivered by Emjosh.]\n\n${input.message}`,
        conversationId: input.conversationId,
        placement: input.placement,
      })),
    };
  }

  /** Stops the running turn of a workspace's agent chat(s), like the stop button. */
  async stopWorkspace(
    caller: ControlCaller,
    input: { workspaceId: string; conversationId?: string }
  ) {
    const { workspace, isSelf } = await this.targetWorkspace(caller, input.workspaceId);
    if (isSelf) throw new Error("A workspace can't stop itself; end your turn instead.");
    return {
      workspaceId: workspace.id,
      ...(await this.requireConversations().stop(workspace.id, input.conversationId)),
    };
  }

  /** Starts another agent chat in a workspace, like the new-chat button. */
  async addWorkspaceAgent(
    caller: ControlCaller,
    input: {
      workspaceId?: string;
      provider: string;
      title?: string;
      prompt?: string;
      options?: Record<string, string | boolean>;
      account?: string;
    }
  ) {
    const { workspace } = await this.targetWorkspace(caller, input.workspaceId);
    this.assertNotArchived(workspace);
    return {
      workspaceId: workspace.id,
      ...(await this.requireConversations().addAgent(workspace.id, {
        provider: input.provider,
        title: input.title,
        prompt: input.prompt,
        options: input.options,
        account: input.account,
      })),
    };
  }

  /**
   * Where every open workspace stands, most pressing first: its status, last report, and why it
   * needs a look (stuck on an approval, errored, finished unread, merged but open, stale).
   */
  async workspaceDigest(filter: { projectId?: string; includeArchived?: boolean }) {
    const workspaces = await this.listWorkspaces(filter);
    const facts = await (this.deps.workspaceFacts?.(
      workspaces.map(({ id, projectId }) => ({ id, projectId }))
    ) ?? Promise.resolve({}));
    const entries = buildDigest(workspaces, facts, Date.now());
    return {
      generatedAt: new Date().toISOString(),
      counts: {
        total: entries.length,
        needAttention: entries.filter((entry) => entry.attention.length > 0).length,
        working: entries.filter((entry) => entry.agentStatus === 'working').length,
      },
      workspaces: entries,
    };
  }

  /** What each agent offers (models, efforts, modes), to pick settings by name. */
  async agentOptions(filter: { agent?: string; match?: string }) {
    return (await this.deps.agentOptions?.(filter)) ?? [];
  }

  /** The agent accounts that exist, to pick from when creating a workspace or chat. */
  async agentAccounts() {
    return (await this.deps.listAgentAccounts?.()) ?? {};
  }

  /** Pins or unpins workspaces in the sidebar. */
  async setWorkspacesPinned(
    caller: ControlCaller,
    input: { workspaceIds: string[]; pinned: boolean }
  ) {
    const done: string[] = [];
    for (const id of input.workspaceIds) {
      const { workspace } = await this.targetWorkspace(caller, id);
      await this.requireConversations().setPinned(workspace.id, input.pinned);
      done.push(workspace.id);
    }
    return { pinned: input.pinned, workspaceIds: done };
  }

  private async callerTaskId(caller: ControlCaller): Promise<string | null> {
    if (!caller.conversationId) return null;
    return (await this.deps.callerContext(caller.conversationId))?.taskId ?? null;
  }

  private async messagingScope(caller: ControlCaller, initiativeId: string | undefined) {
    const taskId = await this.callerTaskId(caller);
    const resolved =
      initiativeId ??
      (taskId ? (await this.requireInitiatives().initiativeOfTask(taskId))?.id : undefined);
    if (!resolved) {
      throw new Error(
        taskId
          ? 'This workspace is not in an initiative; create or join one first.'
          : 'Pass an initiativeId.'
      );
    }
    return { initiativeId: resolved, taskId };
  }

  private requireInitiatives(): ControlInitiatives {
    if (!this.deps.initiatives) throw new Error('Initiatives are not available.');
    return this.deps.initiatives;
  }
}

/** First prompt of a workspace started to lead an initiative. */
export function leadPrompt(input: {
  initiative: Pick<Initiative, 'id' | 'name'>;
  goal: string;
  requester: { id: string; name: string } | null;
}): string {
  return [
    `You lead the Emjosh initiative "${input.initiative.name}" (id ${input.initiative.id}): the ` +
      'place that coordinates its workspaces and keeps the user informed.',
    `Goal:\n${input.goal}`,
    ...(input.requester
      ? [
          `Workspace "${input.requester.name}" (id ${input.requester.id}) asked for this ` +
            'initiative and is a member. It may already be doing part of the work: check with ' +
            'it before assigning that part elsewhere.',
        ]
      : []),
    [
      'How it works:',
      '- The work happens in workspaces (create_workspace, send_to_workspace, post_message); ' +
        'you coordinate. Use as few as the goal needs: one workspace can use in-context ' +
        'subagents for research, and several are for work that lands independently, such as ' +
        'different repositories or separate reviews.',
      '- Members post_message to you when they are done, blocked or need a decision. Those and ' +
        "the user's posts arrive here in batches once your turn ends; status events and fyi " +
        'messages wait in read_messages.',
      '- Keep turns short so you stay responsive. Looking around read-only to understand the ' +
        'problem is fine; heavy work belongs in a workspace. Do not change code, merge, or ' +
        'comment on reviews from this workspace.',
    ].join('\n'),
  ].join('\n\n');
}

/** The lead's notice that one workspace's branch is contained in another's. */
export function containmentNotice(
  from: { id: string; name: string; label?: string },
  into: { id: string; name: string; label?: string }
): string {
  const fromName = labelledName(from.name, from.label, from.id);
  const intoName = labelledName(into.name, into.label, into.id);
  return (
    `${fromName}'s branch is contained in ${intoName}'s; fold ${fromName} into ${intoName}? ` +
    containmentPairTag(from, into)
  );
}

function containmentPairTag(from: { id: string }, into: { id: string }): string {
  return `(merge_workspaces from ${from.id} into ${into.id})`;
}

/** A workspace by id as `F "name"`, or its id when it isn't known. */
function refOf(byId: Map<string, { name: string; label?: string }>, id: string): string {
  const row = byId.get(id);
  return row ? labelledName(row.name, row.label, id) : id;
}

/** What the folded workspace's agent is asked for. */
export function handoffRequest(fromName: string, intoName: string): string {
  return (
    `[From Emjosh: the initiative lead is folding this workspace ("${fromName}") into ` +
    `"${intoName}", whose branch already contains all of this branch's work. This workspace ` +
    'will be archived.] Hand over your context: call the handoff_summary tool once with a ' +
    'concise summary for the agent taking over: what changed and why, decisions made (and ' +
    "alternatives rejected), and open items or follow-ups. Don't change, commit or push " +
    'anything now.'
  );
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
