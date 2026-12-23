import { CHANGE_KINDS } from './protocol';

/** Type declarations Emjosh writes next to a TypeScript event source. */
export const SCRIPT_TYPES_FILE = 'emjosh-events.d.ts';

export const SCRIPT_TYPES = `// Written by Emjosh; changes are overwritten. Use with:
//   import type { SourceMessage, HostMessage } from './emjosh-events';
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
