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
  | 'done-but-open'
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

const PRIORITY: Record<AttentionFlag, number> = {
  stuck: 0,
  'waiting-for-approval': 1,
  errored: 2,
  'unread-result': 3,
  'done-but-open': 4,
  stale: 5,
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

/** The reasons a workspace needs the user's attention, most pressing first. */
export function attentionFor(
  workspace: Pick<
    ControlWorkspace,
    'agentStatus' | 'lastActivityAt' | 'markedDone' | 'pullRequest' | 'archived'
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
  const prState = workspace.pullRequest?.state;
  if (!workspace.archived && (prState === 'merged' || prState === 'closed')) {
    flags.push({
      flag: 'done-but-open',
      why: `its pull request is ${prState} but the workspace is still open`,
    });
  }
  const working = workspace.agentStatus === 'working' || facts?.sessions.some((s) => s.generating);
  if (
    !workspace.archived &&
    !workspace.markedDone &&
    !working &&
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
