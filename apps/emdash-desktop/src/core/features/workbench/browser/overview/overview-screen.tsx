import { AgentStatus } from '@emdash/ui/react/components';
import { Button, MicroLabel, RelativeTime } from '@emdash/ui/react/primitives';
import { Crown } from 'lucide-react';
import { observer } from 'mobx-react-lite';
import { Fragment, useEffect, useState } from 'react';
import { taskAgentStatus } from '@core/features/conversations/api/browser/conversation-selectors';
import { taskConversationStats } from '@core/features/conversations/api/browser/conversation-selectors';
import { getInitiativesStore } from '@core/features/initiatives/api/browser/initiatives-store';
import { InitiativeLabel } from '@core/features/initiatives/contributions/browser/initiative-label';
import { PeerBadge } from '@core/features/peers/contributions/browser/peer-badge';
import { getProjectManagerStore } from '@core/features/projects/api/browser/stores/project-selectors';
import { asAvailableProject } from '@core/features/projects/api/browser/stores/project-selectors';
import { getTaskPrAssociationStore } from '@core/features/source-control/api/browser/stores/task-source-control-selectors';
import type { TaskStore } from '@core/features/tasks/api/browser/stores/task-store';
import { getTaskManagerStore } from '@core/features/tasks/api/browser/task-state/task-selectors';
import { taskManagerStoreToken } from '@core/features/tasks/contributions/browser/project-store-tokens';
import { overviewParkedMemento } from '@core/features/workbench/contributions/mementos';
import { useMemento } from '@core/primitives/mementos/react';
import { cn } from '@core/primitives/styling/browser/cn';
import { registeredTaskData } from '@core/primitives/task-state/browser/task-state';
import { prsToShow } from '@root/src/core/services/pull-requests/api/pr-state';
import { PrIcon } from '@root/src/core/services/pull-requests/browser/components/pr-icon';
import { peerHostOf } from '../sidebar/sidebar-store';
import { SidebarTaskAccountDots } from '../sidebar/task-account-dots';
import { AgentLogoStrip } from '../sidebar/task-agent-logos';
import {
  buildOverview,
  type Attention,
  type OverviewCard,
  type OverviewEntry,
  type NeedsGroup,
  type OverviewPullRequest,
} from './overview-model';

const INITIATIVE_PAGE = 5;
const COLUMN_PAGE = 30;

const keyOf = (projectId: string, taskId: string) => `${projectId}:${taskId}`;

/** Every open workspace on every computer, as plain data for the overview, with its store. */
function collectEntries(): { entries: OverviewEntry[]; stores: Map<string, TaskStore> } {
  const entries: OverviewEntry[] = [];
  const stores = new Map<string, TaskStore>();
  for (const project of getProjectManagerStore().projects.values()) {
    const context = asAvailableProject(project);
    if (!context) continue;
    for (const task of context.get(taskManagerStoreToken).tasks.values()) {
      const data = registeredTaskData(task);
      if (!data || data.archivedAt || data.type === 'automation-run') continue;
      const status = taskAgentStatus(task);
      stores.set(keyOf(project.id, data.id), task);
      entries.push({
        taskId: data.id,
        projectId: project.id,
        projectName: project.name ?? 'project',
        computer: peerHostOf(project),
        name: data.name,
        status: status && status !== 'idle' ? status : null,
        lastActivityAt: data.lastInteractedAt ?? data.updatedAt,
        initiativeId: data.initiativeId,
        done: data.status === 'done',
        prs: getTaskPrAssociationStore(task).allPullRequests.map(
          (pr): OverviewPullRequest => ({
            url: pr.url,
            identifier: pr.identifier,
            createdAt: pr.createdAt,
            status: pr.status,
            isDraft: pr.isDraft,
            checkSummary: pr.checkSummary,
            reviewDecision: pr.reviewDecision,
            mergeableStatus: pr.mergeableStatus,
          })
        ),
        lines: data.workspaceGit
          ? { added: data.workspaceGit.linesAdded, deleted: data.workspaceGit.linesDeleted }
          : undefined,
      });
    }
  }
  return { entries, stores };
}

const TONE: Record<Attention['tone'], string> = {
  red: 'bg-red-500/15 text-red-400',
  amber: 'bg-amber-500/15 text-amber-400',
  green: 'bg-emerald-500/15 text-emerald-400',
};

type CardContext = {
  stores: Map<string, TaskStore>;
  onOpenTask(projectId: string, taskId: string): void;
  onPark(entry: OverviewEntry): void;
};

function Card({
  card,
  context,
  grouped,
}: {
  card: OverviewCard;
  context: CardContext;
  /** Listed under a heading that already gives its first reason. */
  grouped?: boolean;
}) {
  const { entry } = card;
  const task = context.stores.get(keyOf(entry.projectId, entry.taskId));
  const initiative = entry.initiativeId
    ? getInitiativesStore().byId.get(entry.initiativeId)
    : undefined;
  const isLead = initiative?.leadTaskId === entry.taskId;
  const label = initiative?.labels[entry.taskId];
  const providers = task ? Object.keys(taskConversationStats(task)) : [];
  // The column's heading already says why; only the other reasons go on the card.
  const extra = card.attention.slice(grouped ? 1 : 0);
  return (
    // Not a button: the request icons and the actions below are controls of their own.
    <div
      role="button"
      tabIndex={0}
      className="group/row flex w-full cursor-pointer flex-col gap-1 rounded-lg border border-border bg-background-secondary px-3 py-2 text-left hover:bg-background-tertiary"
      onClick={() => context.onOpenTask(entry.projectId, entry.taskId)}
      onKeyDown={(event) => {
        if (event.key === 'Enter' && event.target === event.currentTarget) {
          context.onOpenTask(entry.projectId, entry.taskId);
        }
      }}
    >
      <span className="flex min-w-0 items-center gap-2">
        {entry.status && <AgentStatus status={entry.status} tooltip />}
        {isLead && (
          <Crown
            aria-label="Initiative lead"
            className="size-3.5 shrink-0 text-foreground-tertiary-passive"
          />
        )}
        {label && <InitiativeLabel label={label} />}
        <AgentLogoStrip providerIds={providers} />
        {task && <SidebarTaskAccountDots task={task} />}
        <span className="min-w-0 flex-1 truncate text-sm font-medium text-foreground">
          {entry.name}
        </span>
        <PeerBadge connectionId={entry.computer} />
      </span>
      <span className="flex items-center gap-2 text-xs text-foreground-passive">
        <span className="truncate">{entry.projectName}</span>
        {entry.lastActivityAt && (
          <RelativeTime value={entry.lastActivityAt} className="tabular-nums" compact />
        )}
        {entry.lines && (entry.lines.added > 0 || entry.lines.deleted > 0) && (
          <span className="tabular-nums">
            <span className="text-emerald-400">+{entry.lines.added}</span>{' '}
            <span className="text-red-400">−{entry.lines.deleted}</span>
          </span>
        )}
        {prsToShow(entry.prs).map((pr) => (
          <PrIcon key={pr.url} pr={pr} />
        ))}
      </span>
      {extra.length > 0 && (
        <span className="flex flex-wrap gap-1">
          {extra.map((reason) => (
            <span
              key={reason.kind}
              className={cn('rounded px-1.5 py-0.5 text-[11px] font-medium', TONE[reason.tone])}
            >
              {reason.label}
            </span>
          ))}
        </span>
      )}
      {card.attention.some((reason) => reason.kind === 'review-done') && (
        <span className="flex justify-end gap-1" onClick={(event) => event.stopPropagation()}>
          <Button
            variant="ghost"
            size="xs"
            title="Not done yet: stop asking until another request lands"
            onClick={() => context.onPark(entry)}
          >
            Park
          </Button>
          <Button
            variant="secondary"
            size="xs"
            title="Done: archive it (it can be restored)"
            onClick={() => void getTaskManagerStore(entry.projectId)?.archiveTask(entry.taskId)}
          >
            Archive
          </Button>
        </span>
      )}
    </div>
  );
}

function Column({
  title,
  count,
  tinted,
  children,
}: {
  title: string;
  count: number;
  tinted?: boolean;
  children: React.ReactNode;
}) {
  return (
    <section
      className={cn(
        'flex min-h-0 min-w-0 flex-1 flex-col border-r border-border last:border-r-0',
        tinted && 'bg-foreground/[0.03]'
      )}
    >
      <header className="flex h-10 shrink-0 items-center gap-2 px-4">
        <MicroLabel className="font-medium text-foreground-tertiary-passive">{title}</MicroLabel>
        <span className="text-xs text-foreground-passive">{count}</span>
      </header>
      <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-3 pb-4">{children}</div>
    </section>
  );
}

function ShowMore({ remaining, onClick }: { remaining: number; onClick: () => void }) {
  return (
    <Button variant="ghost" size="sm" onClick={onClick}>
      Show {remaining} more
    </Button>
  );
}

/** The overview: what needs you, the initiatives, and the standalone workspaces. */
export const OverviewScreen = observer(function OverviewScreen({
  onOpenTask,
}: {
  onOpenTask(projectId: string, taskId: string): void;
}) {
  const manager = getProjectManagerStore();
  // A window of its own has loaded no project's tasks yet.
  useEffect(() => {
    for (const project of manager.projects.values()) {
      void manager.hydrateProjectContext(project.id).catch(() => {});
    }
  }, [manager, manager.projects.size]);

  const initiatives = getInitiativesStore().initiatives;
  const [{ parked }, setParked] = useMemento(overviewParkedMemento);
  const { entries, stores } = collectEntries();
  for (const entry of entries) entry.parkedPrs = parked[keyOf(entry.projectId, entry.taskId)];
  const columns = buildOverview(
    entries,
    initiatives.map(({ id, name, leadTaskId }) => ({ id, name, leadTaskId: leadTaskId ?? null }))
  );
  const onPark = (entry: OverviewEntry) =>
    setParked((current) => ({
      ...current,
      parked: {
        ...current.parked,
        [keyOf(entry.projectId, entry.taskId)]: entry.prs.map((pr) => pr.url),
      },
    }));
  const context: CardContext = { stores, onOpenTask, onPark };
  const [shown, setShown] = useState<Record<string, number>>({});
  const limit = (key: string, first: number) => shown[key] ?? first;
  const more = (key: string, first: number) =>
    setShown((current) => ({ ...current, [key]: limit(key, first) + 30 }));

  const needsCount = columns.needsYou.reduce((sum, group) => sum + group.cards.length, 0);
  const initiativeCount = columns.initiatives.reduce((sum, group) => sum + group.cards.length, 0);
  const standaloneLimit = limit('standalone', COLUMN_PAGE);

  return (
    <div className="flex h-full min-h-0 bg-background text-foreground">
      <Column title="Needs you" count={needsCount}>
        {needsCount === 0 && (
          <p className="px-1 text-sm text-foreground-passive">Nothing needs you right now.</p>
        )}
        {columns.needsYou.map((group: NeedsGroup) => (
          <Fragment key={group.attention.kind}>
            <div className="flex items-center gap-2 px-1 pt-2">
              <span
                className={cn(
                  'rounded px-1.5 py-0.5 text-[11px] font-medium',
                  TONE[group.attention.tone]
                )}
              >
                {group.attention.label}
              </span>
              <span className="text-xs text-foreground-passive">{group.cards.length}</span>
            </div>
            {group.cards.map((card) => (
              <Card
                key={keyOf(card.entry.projectId, card.entry.taskId)}
                card={card}
                context={context}
                grouped
              />
            ))}
          </Fragment>
        ))}
      </Column>
      <Column title="Initiatives" count={initiativeCount} tinted>
        {columns.initiatives.length === 0 && (
          <p className="px-1 text-sm text-foreground-passive">No initiatives with open work.</p>
        )}
        {columns.initiatives.map(({ initiative, cards }) => {
          const key = `initiative:${initiative.id}`;
          const visible = cards.slice(0, limit(key, INITIATIVE_PAGE));
          return (
            <Fragment key={initiative.id}>
              <div className="flex items-center gap-2 px-1 pt-2 text-sm font-medium text-foreground-secondary">
                <span className="truncate">{initiative.name}</span>
                <span className="text-xs font-normal text-foreground-passive">{cards.length}</span>
              </div>
              {visible.map((card) => (
                <Card
                  key={keyOf(card.entry.projectId, card.entry.taskId)}
                  card={card}
                  context={context}
                />
              ))}
              {cards.length > visible.length && (
                <ShowMore
                  remaining={cards.length - visible.length}
                  onClick={() => more(key, INITIATIVE_PAGE)}
                />
              )}
            </Fragment>
          );
        })}
      </Column>
      <Column title="Workspaces" count={columns.standalone.length}>
        {columns.standalone.slice(0, standaloneLimit).map((card) => (
          <Card
            key={keyOf(card.entry.projectId, card.entry.taskId)}
            card={card}
            context={context}
          />
        ))}
        {columns.standalone.length > standaloneLimit && (
          <ShowMore
            remaining={columns.standalone.length - standaloneLimit}
            onClick={() => more('standalone', COLUMN_PAGE)}
          />
        )}
      </Column>
    </div>
  );
});
