/**
 * Translation between another computer's own view of itself and this app's view of it.
 *
 * To the other computer everything on it is local. Here the same projects, tasks and files belong
 * to a remote host called `peer-<id>`, which is what keeps them apart from this computer's own
 * (two computers can hold the same path). Values from the peer are rewritten to name that host;
 * values going to the peer are rewritten back.
 *
 * Only plain objects, arrays and strings are walked; anything else (bytes, dates) passes through.
 */

const LOCAL_URI = 'emdash-file://v2/local/local/';
const remoteUri = (host: string) => `emdash-file://v2/remote/${encodeURIComponent(host)}/`;

type Json = unknown;

const isPlain = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' &&
  value !== null &&
  !Array.isArray(value) &&
  (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);

function map(value: Json, visit: (value: Json) => Json): Json {
  if (typeof value === 'string') return visit(value);
  if (Array.isArray(value)) return visit(value.map((item) => map(item, visit)));
  if (isPlain(value)) {
    const copy: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) copy[key] = map(item, visit);
    return visit(copy);
  }
  return value;
}

const keysOf = (value: Record<string, unknown>) => Object.keys(value).sort().join(',');

/** A value from the peer, as this app should see it (its local things belong to `host`). */
export function fromPeer(value: Json, host: string): Json {
  return map(value, (current) => {
    if (typeof current === 'string') {
      if (current === 'local:local') return `remote:${encodeURIComponent(host)}`;
      return current.includes(LOCAL_URI) ? current.split(LOCAL_URI).join(remoteUri(host)) : current;
    }
    if (!isPlain(current)) return current;
    const keys = keysOf(current);
    // A host reference.
    if (keys === 'id,type' && current['type'] === 'local' && current['id'] === 'local') {
      return { type: 'remote', id: host };
    }
    // Host parameters of a project or a request: `{ type: 'local' }`.
    if (keys === 'type' && current['type'] === 'local') {
      return { type: 'ssh', connectionId: host };
    }
    // A project.
    if (
      current['type'] === 'local' &&
      typeof current['path'] === 'string' &&
      'repositoryWorkspaceId' in current
    ) {
      return { ...current, type: 'ssh', connectionId: host };
    }
    // A task's active workspace.
    if (
      typeof current['workspaceId'] === 'string' &&
      typeof current['path'] === 'string' &&
      current['sshConnectionId'] === undefined &&
      Object.keys(current).every((key) => key === 'workspaceId' || key === 'path')
    ) {
      return { ...current, sshConnectionId: host };
    }
    return current;
  });
}

/** A value for the peer, with everything that names `host` turned back into the peer's local. */
export function toPeer(value: Json, host: string): Json {
  const uri = remoteUri(host);
  const serialized = `remote:${encodeURIComponent(host)}`;
  return map(value, (current) => {
    if (typeof current === 'string') {
      if (current === serialized) return 'local:local';
      return current.includes(uri) ? current.split(uri).join(LOCAL_URI) : current;
    }
    if (!isPlain(current)) return current;
    const keys = keysOf(current);
    if (keys === 'id,type' && current['type'] === 'remote' && current['id'] === host) {
      return { type: 'local', id: 'local' };
    }
    if (
      keys === 'connectionId,type' &&
      current['type'] === 'ssh' &&
      current['connectionId'] === host
    ) {
      return { type: 'local' };
    }
    if (
      current['type'] === 'ssh' &&
      current['connectionId'] === host &&
      'repositoryWorkspaceId' in current
    ) {
      const { connectionId: _removed, ...rest } = current;
      return { ...rest, type: 'local' };
    }
    if (current['sshConnectionId'] === host) {
      const { sshConnectionId: _removed, ...rest } = current;
      return rest;
    }
    return current;
  });
}

/** The ids of things on the peer found in a value: how later requests find their way back. */
export function idsIn(value: Json, into: Set<string>): void {
  const text = typeof value === 'string' ? value : safeStringify(value);
  for (const match of text.matchAll(UUID)) into.add(match[0].toLowerCase());
}

const UUID = /[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/g;

export function uuidsInText(text: string): string[] {
  return [...text.matchAll(UUID)].map((match) => match[0].toLowerCase());
}

function safeStringify(value: Json): string {
  try {
    return JSON.stringify(value) ?? '';
  } catch {
    return '';
  }
}
