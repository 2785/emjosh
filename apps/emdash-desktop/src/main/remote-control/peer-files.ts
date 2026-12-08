import { mkdir, realpath, stat } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';

/** Folders under the home directory that hold credentials; never readable or writable by peers. */
const SENSITIVE_HOME_DIRS = [
  '.ssh',
  '.aws',
  '.gnupg',
  '.kube',
  '.azure',
  '.docker',
  '.config',
  '.claude',
  '.codex',
  '.gemini',
  '.netrc',
  '.npmrc',
  '.pgpass',
  'Library/Keychains',
  'Library/Application Support/emjosh',
  'AppData',
];

export type TransferPolicy = {
  /** Where files land when the sender names no folder. */
  inbox: string;
  /** The absolute, symlink-free path a peer may use for a file (existing or to be created). */
  resolveFile(path: string): Promise<string>;
  /** The inbox path for a file name. */
  inboxPath(name: string): Promise<string>;
};

/**
 * What a paired computer may read and write: anything under the home directory or the temp
 * directory except credential folders. A path is judged after symlinks are resolved, so a link
 * can't lead out.
 */
export function createTransferPolicy(options: {
  home: string;
  tmp: string;
  inbox?: string;
}): TransferPolicy {
  const home = resolve(options.home);
  const tmp = resolve(options.tmp);
  const inbox = options.inbox ?? join(home, 'Emjosh Transfers');
  const sensitive = SENSITIVE_HOME_DIRS.map((dir) => join(home, dir));

  /** A folder under both its given name and its real one (the home folder may be a link). */
  const names = async (path: string) => {
    const real = await realpath(path).catch(() => path);
    return real === path ? [path] : [path, real];
  };
  let roots: Promise<{ homes: string[]; tmps: string[]; sensitive: string[] }> | undefined;
  const rootsOf = () =>
    (roots ??= (async () => ({
      homes: await names(home),
      tmps: await names(tmp),
      sensitive: (await Promise.all(sensitive.map(names))).flat(),
    }))());

  const within = (parent: string, path: string) => {
    const rel = relative(parent, path);
    return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
  };
  const allowed = async (path: string) => {
    const { homes, tmps, sensitive: blocked } = await rootsOf();
    return (
      [...homes, ...tmps].some((root) => within(root, path)) &&
      !blocked.some((dir) => within(dir, path))
    );
  };

  /** The nearest existing ancestor, resolved, with the rest of the path re-appended. */
  async function realish(path: string): Promise<string> {
    const parts: string[] = [];
    let current = path;
    for (;;) {
      try {
        return join(await realpath(current), ...parts.reverse());
      } catch {
        const parent = dirname(current);
        if (parent === current) return path;
        parts.push(basename(current));
        current = parent;
      }
    }
  }

  return {
    inbox,
    async resolveFile(path) {
      if (!isAbsolute(path)) throw new PeerFileError(400, 'Use an absolute path.');
      const normalized = resolve(path);
      const real = await realish(normalized);
      if (!(await allowed(normalized)) || !(await allowed(real))) {
        throw new PeerFileError(403, 'That path is not available for transfer.');
      }
      return real;
    },
    async inboxPath(name) {
      const safe = basename(name).replace(/[\\/\0]/g, '_');
      if (!safe || safe === '.' || safe === '..')
        throw new PeerFileError(400, 'Invalid file name.');
      await mkdir(inbox, { recursive: true });
      return join(await realish(inbox), safe);
    },
  };
}

export class PeerFileError extends Error {
  constructor(
    readonly status: number,
    message: string
  ) {
    super(message);
  }
}

/** A regular file's size, or null when the path isn't one. */
export async function fileSize(path: string): Promise<number | null> {
  try {
    const info = await stat(path);
    return info.isFile() ? info.size : null;
  } catch {
    return null;
  }
}
