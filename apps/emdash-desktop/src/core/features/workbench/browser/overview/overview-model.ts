import type { PrStateInput } from '@core/services/pull-requests/api/pr-state';
/**
 * The overview screen's three columns, from plain data: what needs you (whatever the initiative),
 * the initiatives with their workspaces, and the standalone workspaces.
 */

export type OverviewAgentStatus =
  | 'working'
  | 'background'
  | 'awaiting-input'
  | 'error'
  | 'completed';

export type OverviewPullRequest = PrStateInput & {
  url: string;
  identifier: string | null;
  createdAt: string;
};

export type OverviewEntry = {
  taskId: string;
  projectId: string;
  projectName: string;
  /** The paired computer it lives on (`peer-<id>`), or null for this computer. */
  computer: string | null;
  name: string;
  /** Null when the agent is idle and has nothing unseen. */
  status: OverviewAgentStatus | null;
  /** When it was last used, as a parseable timestamp. */
  lastActivityAt: string | undefined;
  initiativeId: string | undefined;
  /** The workspace is marked done. */
  done: boolean;
  prs: OverviewPullRequest[];
  /** Request URLs the user has parked as "landed, but the work isn't done". */
  parkedPrs?: string[];
  lines: { added: number; deleted: number } | undefined;
};

export type AttentionKind =
  | 'waiting'
  | 'errored'
  | 'conflicts'
  | 'checks-failing'
  | 'changes-requested'
  | 'finished'
  | 'review-done'
  | 'ready';

export type Attention = { kind: AttentionKind; label: string; tone: 'red' | 'amber' | 'green' };

/** Most pressing first. */
const ORDER: AttentionKind[] = [
  'waiting',
  'errored',
  'conflicts',
  'checks-failing',
  'changes-requested',
  'finished',
  'review-done',
  'ready',
];

/** Why a workspace needs a look (or is ready to land), most pressing first; empty when it doesn't. */
export function attentionOf(entry: OverviewEntry): Attention[] {
  const found = new Map<AttentionKind, Attention>();
  const add = (kind: AttentionKind, label: string, tone: Attention['tone']) =>
    found.set(kind, { kind, label, tone });

  if (entry.status === 'awaiting-input') add('waiting', 'Waiting for you', 'amber');
  if (entry.status === 'error') add('errored', 'Errored', 'red');
  if (entry.status === 'completed') add('finished', 'Finished, not looked at', 'green');

  // An agent still at it, or watching something in the background, has the problems in hand.
  const busy = entry.status === 'working' || entry.status === 'background';
  const open = entry.prs.filter((pr) => pr.status === 'open');
  for (const pr of open) {
    if (!busy) {
      if (pr.mergeableStatus === 'CONFLICTING') add('conflicts', 'Merge conflicts', 'red');
      if (pr.checkSummary === 'FAILURE' || pr.checkSummary === 'ERROR') {
        add('checks-failing', 'Checks failing', 'red');
      }
      if (pr.reviewDecision === 'CHANGES_REQUESTED') {
        add('changes-requested', 'Changes requested', 'amber');
      }
    }
    if (
      !pr.isDraft &&
      pr.checkSummary === 'SUCCESS' &&
      pr.reviewDecision === 'APPROVED' &&
      pr.mergeableStatus !== 'CONFLICTING'
    ) {
      add('ready', 'Ready to merge', 'green');
    }
  }
  if (
    !busy &&
    !entry.done &&
    entry.prs.length > 0 &&
    entry.prs.every((pr) => pr.status === 'merged' || pr.status === 'closed') &&
    // Parked until another request lands.
    !entry.prs.every((pr) => entry.parkedPrs?.includes(pr.url))
  ) {
    add('review-done', 'Review done, workspace still open', 'green');
  }
  return ORDER.flatMap((kind) => found.get(kind) ?? []);
}

export type OverviewInitiative = { id: string; name: string; leadTaskId: string | null };

export type OverviewCard = { entry: OverviewEntry; attention: Attention[] };

/** Workspaces whose most pressing need is the same, listed under that need. */
export type NeedsGroup = { attention: Attention; cards: OverviewCard[] };

export type OverviewColumns = {
  /**
   * Everything that needs a look, whichever initiative or computer it belongs to, grouped by its
   * most pressing need (most pressing group first).
   */
  needsYou: NeedsGroup[];
  initiatives: {
    initiative: OverviewInitiative;
    /** Lead first, then the rest by activity. */
    cards: OverviewCard[];
  }[];
  /** Workspaces in no initiative: working ones first, then by activity. */
  standalone: OverviewCard[];
};

const time = (entry: OverviewEntry) => Date.parse(entry.lastActivityAt ?? '') || 0;
const byActivity = (a: OverviewCard, b: OverviewCard) => time(b.entry) - time(a.entry);

/** Splits workspaces into the overview's columns. */
export function buildOverview(
  entries: readonly OverviewEntry[],
  initiatives: readonly OverviewInitiative[]
): OverviewColumns {
  const known = new Map(initiatives.map((initiative) => [initiative.id, initiative]));
  const cards = entries.map((entry): OverviewCard => ({ entry, attention: attentionOf(entry) }));

  const groups = new Map<AttentionKind, NeedsGroup>();
  for (const card of cards.filter((c) => c.attention.length > 0).sort(byActivity)) {
    const top = card.attention[0]!;
    const group = groups.get(top.kind);
    if (group) group.cards.push(card);
    else groups.set(top.kind, { attention: top, cards: [card] });
  }
  const needsYou = ORDER.flatMap((kind) => groups.get(kind) ?? []);

  const members = new Map<string, OverviewCard[]>();
  const standalone: OverviewCard[] = [];
  for (const card of cards) {
    const id = card.entry.initiativeId;
    if (id && known.has(id)) {
      const list = members.get(id);
      if (list) list.push(card);
      else members.set(id, [card]);
    } else {
      standalone.push(card);
    }
  }

  const activity = (list: OverviewCard[]) => Math.max(0, ...list.map((card) => time(card.entry)));
  const grouped = [...members]
    .map(([id, list]) => {
      const initiative = known.get(id)!;
      return {
        initiative,
        cards: [...list].sort(
          (a, b) =>
            Number(b.entry.taskId === initiative.leadTaskId) -
              Number(a.entry.taskId === initiative.leadTaskId) || byActivity(a, b)
        ),
      };
    })
    .sort((a, b) => activity(b.cards) - activity(a.cards));

  standalone.sort(
    (a, b) =>
      Number(b.entry.status === 'working') - Number(a.entry.status === 'working') ||
      byActivity(a, b)
  );
  return { needsYou, initiatives: grouped, standalone };
}
