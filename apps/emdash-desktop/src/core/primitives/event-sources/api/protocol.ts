import { z } from 'zod';

/**
 * The contract between Emjosh and an event source: a user's script that reports what happens to
 * pull and merge requests. Each side writes one JSON object per line; the script writes to
 * stdout, Emjosh to the script's stdin.
 */

export const PROTOCOL_VERSION = 1;

/** What can happen to a request. Workspaces choose which of these reach their agent. */
export const CHANGE_KINDS = [
  'pipeline_failed',
  'pipeline_passed',
  'pushed',
  'comment',
  'approved',
  'changes_requested',
  'merged',
  'closed',
] as const;

export const changeKindSchema = z.enum(CHANGE_KINDS);
export type ChangeKind = z.infer<typeof changeKindSchema>;

/** What a workspace hears about unless it says otherwise. */
export const DEFAULT_WATCH_KINDS: readonly ChangeKind[] = [
  'pipeline_failed',
  'pushed',
  'comment',
  'changes_requested',
  'merged',
  'closed',
];

/** A GitLab merge request or GitHub pull request, by its web URL. */
export const requestUrlSchema = z
  .url({ protocol: /^https$/ })
  .regex(/^https:\/\/[^?#\s]+\/(-\/merge_requests|pull)\/\d+$/, 'not a merge or pull request URL');

const requestStateSchema = z.strictObject({
  status: z.enum(['open', 'merged', 'closed']),
  draft: z.boolean(),
  title: z.string().max(1000),
  sourceBranch: z.string().min(1).max(500),
  targetBranch: z.string().min(1).max(500),
  author: z.string().max(200).nullable(),
  checks: z.enum(['passing', 'failing', 'running']).nullable(),
  review: z.enum(['approved', 'changes_requested', 'required']).nullable(),
  conflicts: z.boolean().nullable(),
});
export type RequestState = z.infer<typeof requestStateSchema>;

const changeSchema = z.strictObject({
  kind: changeKindSchema,
  /** Who did it, when someone did. */
  actor: z.string().max(200).nullable(),
  /** What happened, as the agent should read it. */
  text: z.string().min(1).max(4000),
});

export const sourceMessageSchema = z.discriminatedUnion('type', [
  z.strictObject({
    v: z.literal(PROTOCOL_VERSION),
    type: z.literal('hello'),
    /** URL prefixes this source reports on; Emjosh stops polling those repositories. */
    covers: z.array(z.url({ protocol: /^https$/ })).max(100),
  }),
  z.strictObject({
    v: z.literal(PROTOCOL_VERSION),
    type: z.literal('pull_request'),
    url: requestUrlSchema,
    /** When this state was true. Older than what Emjosh has is ignored. */
    at: z.iso.datetime({ offset: true }),
    /** The whole current state, not a difference. */
    state: requestStateSchema,
    /** Left out when the event only updates what's shown. */
    change: changeSchema.optional(),
  }),
  z.strictObject({
    v: z.literal(PROTOCOL_VERSION),
    type: z.literal('synced'),
  }),
]);
export type SourceMessage = z.infer<typeof sourceMessageSchema>;
export type RequestEvent = Extract<SourceMessage, { type: 'pull_request' }>;

/** Emjosh to the script: report the current state of these. */
export type HostMessage = { v: typeof PROTOCOL_VERSION; type: 'watch'; urls: string[] };

export const prWatchSchema = z.strictObject({
  url: requestUrlSchema,
  on: z.array(changeKindSchema).min(1),
  ignoreActors: z.array(z.string()).optional(),
});
export type PrWatch = z.infer<typeof prWatchSchema>;

export type EventSourceStatus = {
  name: string;
  running: boolean;
  lastEventAt: number | null;
  /** The last line that was dropped, and why. */
  lastRejected: { line: string; reason: string; at: number } | null;
  rejected: number;
  lastError: string | null;
};

export function parseSourceLine(
  line: string
): { ok: true; message: SourceMessage } | { ok: false; reason: string } {
  let json: unknown;
  try {
    json = JSON.parse(line);
  } catch {
    return { ok: false, reason: 'not JSON' };
  }
  const parsed = sourceMessageSchema.safeParse(json);
  if (parsed.success) return { ok: true, message: parsed.data };
  const issue = parsed.error.issues[0];
  return {
    ok: false,
    reason: issue ? `${issue.path.join('.') || 'message'}: ${issue.message}` : 'invalid',
  };
}
