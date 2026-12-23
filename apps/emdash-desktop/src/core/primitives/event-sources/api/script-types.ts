import { CHANGE_KINDS } from './protocol';

/** How to write an event source: Emjosh writes it next to TypeScript ones and tells agents. */
export const SCRIPT_TYPES_FILE = 'emjosh-events.d.ts';

export const SCRIPT_TYPES = `// Written by Emjosh; changes are overwritten. Use with:
//   import type { SourceMessage, HostMessage } from './emjosh-events';
//
// An event source is a long-running script, added under Settings → Integrations. A .ts or .js
// file runs with Emjosh's own Node (no dependencies, erasable TypeScript only); any other
// command runs in the user's shell. Print one JSON message per line on stdout; use stderr for logs.
//
// - Once events are arriving, send 'hello' with the URL prefixes you report on in 'covers'.
//   Emjosh stops polling those repositories, so list only what you really keep current.
// - On a problem you expect to pass (a dropped connection), retry, and send 'hello' with
//   'covers: []' if it lasts, so polling resumes meanwhile.
// - On a problem you can't recover from (signed out, access refused, a rejected request),
//   write why to stderr and exit non-zero. Never stay running while reporting nothing: when
//   the script exits its covers are dropped, and Emjosh shows the reason and restarts it
//   with backoff.
// - Exit when stdin closes.
// - 'watch' names requests to report the current state of: a 'pull_request' for each, then
//   'synced'.
// - Put 'change' on things a person would want to hear about, not progress such as one job of
//   many passing, and not on the user's own actions.
export type ChangeKind = ${CHANGE_KINDS.map((kind) => `'${kind}'`).join(' | ')};

export type RequestState = {
  status: 'open' | 'merged' | 'closed';
  draft: boolean;
  title: string;
  sourceBranch: string;
  targetBranch: string;
  author: string | null;
  checks: 'passing' | 'failing' | 'running' | null;
  review: 'approved' | 'changes_requested' | 'required' | null;
  conflicts: boolean | null;
};

/** One JSON object per line on stdout. Anything else is dropped. */
export type SourceMessage =
  | { v: 1; type: 'hello'; covers: string[] }
  | {
      v: 1;
      type: 'pull_request';
      url: string;
      at: string;
      state: RequestState;
      change?: { kind: ChangeKind; actor: string | null; text: string };
    }
  | { v: 1; type: 'synced' };

/** One JSON object per line on stdin: report these, then 'synced'. */
export type HostMessage = { v: 1; type: 'watch'; urls: string[] };
`;
