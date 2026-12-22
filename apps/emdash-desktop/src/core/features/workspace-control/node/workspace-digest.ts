import type { ControlWorkspace } from './workspace-control-service';

/** What the app knows about a workspace's agent chats beyond its listing. */
export type DigestFacts = {
  /** A chat finished and its result hasn't been looked at. */
  unread: boolean;
  /** Live sessions of the workspace's agent chats; empty when none is running. */
  sessions: {
    generating: boolean;
    pendingPermissions: number;
    turnErrored: boolean;
    queuedPrompts: number;
  }[];
  /** The end of the latest assistant message, to say what the workspace last reported. */
  lastMessage?: string;
};

export type AttentionFlag =
  | 'stuck'
  | 'waiting-for-approval'
  | 'errored'
  | 'unread-result'
  | 'checks-failing'
  | 'done-but-open'
  | 'review-idle'
  | 'stale';

export type DigestEntry = Pick<
  ControlWorkspace,
  | 'id'
  | 'name'
  | 'link'
  | 'projectName'
  | 'branch'
  | 'agentStatus'
  | 'lastActivityAt'
  | 'initiativeId'
  | 'label'
  | 'markedDone'
  | 'pullRequest'
  | 'reviews'
  | 'initiativeActivity'
> & {
  /** Why it needs a look, most pressing first; empty when nothing does. */
  attention: { flag: AttentionFlag; why: string }[];
  lastMessage?: string;
};

/** A turn waiting on an approval for this long is stuck rather than just waiting. */
export const STUCK_AFTER_MS = 10 * 60 * 1000;
/** An idle, unfinished workspace untouched for this long is stale. */
export const STALE_AFTER_MS = 3 * 24 * 60 * 60 * 1000;
/** An open review nobody has touched for this long is idle. */
export const REVIEW_IDLE_AFTER_MS = 3 * 24 * 60 * 60 * 1000;

const PRIORITY: Record<AttentionFlag, number> = {
  stuck: 0,
  'waiting-for-approval': 1,
  errored: 2,
  'unread-result': 3,
  'checks-failing': 4,
  'done-but-open': 5,
  'review-idle': 6,
  stale: 7,
};

/** `lastActivityAt` is a UTC "YYYY-MM-DD HH:MM:SS" or ISO string. */
function ageMs(lastActivityAt: string | null, now: number): number | null {
  if (!lastActivityAt) return null;
  const parsed = Date.parse(
    lastActivityAt.includes('T') ? lastActivityAt : `${lastActivityAt.replace(' ', 'T')}Z`
  );
  return Number.isNaN(parsed) ? null : now - parsed;
}

function describeAge(ms: number): string {
  const minutes = Math.round(ms / 60_000);
  if (minutes < 90) return `${minutes} min`;
  const hours = Math.round(minutes / 60);
  return hours < 48 ? `${hours} h` : `${Math.round(hours / 24)} days`;
}

const reviewName = (review: { repository: string; number?: number; provider: string }) =>
  `${review.repository}${review.number ? (review.provider === 'gitlab' ? `!${review.number}` : `#${review.number}`) : ''}`;

/** The reasons a workspace needs the user's attention, most pressing first. */
export function attentionFor(
  workspace: Pick<
    ControlWorkspace,
    'agentStatus' | 'lastActivityAt' | 'markedDone' | 'pullRequest' | 'reviews' | 'archived'
  >,
  facts: DigestFacts | undefined,
  now: number
): DigestEntry['attention'] {
  const flags: DigestEntry['attention'] = [];
  const age = ageMs(workspace.lastActivityAt, now);
  const pending = facts?.sessions.reduce((sum, s) => sum + s.pendingPermissions, 0) ?? 0;

  if (pending > 0) {
    if (age !== null && age >= STUCK_AFTER_MS) {
      flags.push({
        flag: 'stuck',
        why: `waiting ${describeAge(age)} for approval of ${pending} request${pending === 1 ? '' : 's'}`,
      });
    } else {
      flags.push({
        flag: 'waiting-for-approval',
        why: `waiting for approval of ${pending} request${pending === 1 ? '' : 's'}`,
      });
    }
  }
  if (facts?.sessions.some((session) => session.turnErrored) || workspace.agentStatus === 'error') {
    flags.push({ flag: 'errored', why: 'its last turn ended in an error' });
  }
  if (facts?.unread && workspace.agentStatus === 'completed') {
    flags.push({ flag: 'unread-result', why: 'finished, and its result hasn’t been looked at' });
  }
  const reviews = [...(workspace.reviews?.github ?? []), ...(workspace.reviews?.gitlab ?? [])];
  // An agent still at it, or watching something in the background, has these in hand.
  const busy =
    workspace.agentStatus === 'working' ||
    workspace.agentStatus === 'background' ||
    Boolean(facts?.sessions.some((s) => s.generating));
  const failing = reviews.filter(
    (review) => review.state !== 'merged' && review.checks === 'failing'
  );
  if (!busy && failing.length > 0) {
    flags.push({
      flag: 'checks-failing',
      why: `checks are failing on ${failing.map(reviewName).join(', ')}`,
    });
  }
  const prState = workspace.pullRequest?.state;
  const allReviewsDone =
    reviews.length > 0 && reviews.every((r) => r.state === 'merged' || r.state === 'closed');
  if (!busy && !workspace.archived && (prState === 'merged' || prState === 'closed' || allReviewsDone)) {
    const states = [...new Set(reviews.map((review) => review.state))].join('/');
    flags.push({
      flag: 'done-but-open',
      why: `its ${states || prState} review${reviews.length > 1 ? 's are' : ' is'} done but the workspace is still open`,
    });
  }
  const idle = reviews.filter((review) => {
    if (review.state !== 'open' && review.state !== 'draft') return false;
    const reviewAge = ageMs(review.updatedAt, now);
    return reviewAge !== null && reviewAge >= REVIEW_IDLE_AFTER_MS;
  });
  if (!workspace.archived && idle.length > 0) {
    const oldest = Math.max(...idle.map((review) => ageMs(review.updatedAt, now) ?? 0));
    flags.push({
      flag: 'review-idle',
      why: `${idle.map(reviewName).join(', ')} open with no activity for ${describeAge(oldest)}`,
    });
  }
  if (
    !workspace.archived &&
    !workspace.markedDone &&
    !busy &&
    pending === 0 &&
    age !== null &&
    age >= STALE_AFTER_MS
  ) {
    flags.push({ flag: 'stale', why: `no activity for ${describeAge(age)}` });
  }
  return flags.sort((a, b) => PRIORITY[a.flag] - PRIORITY[b.flag]);
}

/** Workspaces with their attention flags, the most pressing first, then working, then the rest. */
export function buildDigest(
  workspaces: readonly ControlWorkspace[],
  facts: Readonly<Record<string, DigestFacts>>,
  now: number
): DigestEntry[] {
  const entries = workspaces.map((workspace): DigestEntry => {
    const f = facts[workspace.id];
    return {
      id: workspace.id,
      name: workspace.name,
      ...(workspace.link && { link: workspace.link }),
      projectName: workspace.projectName,
      branch: workspace.branch,
      agentStatus: workspace.agentStatus,
      lastActivityAt: workspace.lastActivityAt,
      initiativeId: workspace.initiativeId,
      ...(workspace.label && { label: workspace.label }),
      ...(workspace.markedDone && { markedDone: workspace.markedDone }),
      pullRequest: workspace.pullRequest,
      ...(workspace.reviews && { reviews: workspace.reviews }),
      ...(workspace.initiativeActivity && { initiativeActivity: workspace.initiativeActivity }),
      attention: attentionFor(workspace, f, now),
      ...(f?.lastMessage && { lastMessage: f.lastMessage }),
    };
  });
  const rank = (entry: DigestEntry) =>
    entry.attention.length > 0
      ? PRIORITY[entry.attention[0]!.flag]
      : entry.agentStatus === 'working'
        ? 10
        : 11;
  const recency = (entry: DigestEntry) =>
    ageMs(entry.lastActivityAt, now) ?? Number.MAX_SAFE_INTEGER;
  return entries.sort((a, b) => rank(a) - rank(b) || recency(a) - recency(b));
}

/** The last `max` characters of a message, whole words, with an ellipsis when cut. */
export function endOfMessage(text: string, max = 500): string {
  const trimmed = text.trim();
  if (trimmed.length <= max) return trimmed;
  const tail = trimmed.slice(-max);
  const space = tail.indexOf(' ');
  return `…${space > 0 && space < 40 ? tail.slice(space + 1) : tail}`;
}
