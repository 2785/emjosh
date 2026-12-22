export type HostWatch = {
  /** The paired computer the project lives on, if any: its `local` is not this computer's. */
  computer: string | null;
  host: string;
  projectId: string;
};

/**
 * One subscription per computer and host, shared by everything that watches it. A host's session list is the
 * same whichever project asks (the project only has to be attached), and there is one watcher
 * per workspace, so a subscription each would download the whole list once per workspace.
 */
export function shareByHost<T>(
  open: (
    host: string,
    projectId: string,
    onValue: (value: T) => void,
    onFailure: () => void
  ) => () => void
) {
  type Watcher = { projectId: string; listener: (value: T) => void };
  type Shared = {
    watchers: Set<Watcher>;
    projectId: string;
    last?: { value: T };
    failed: boolean;
    close: () => void;
  };
  const hosts = new Map<string, Shared>();

  function start(host: string, shared: Shared, projectId: string): void {
    shared.projectId = projectId;
    shared.failed = false;
    shared.close = open(
      host,
      projectId,
      (value) => {
        shared.last = { value };
        for (const watcher of shared.watchers) watcher.listener(value);
      },
      () => (shared.failed = true)
    );
  }

  return ({ computer, host, projectId }: HostWatch, listener: (value: T) => void): (() => void) => {
    const watcher: Watcher = { projectId, listener };
    const key = `${computer ?? ''}|${host}`;
    let shared = hosts.get(key);
    if (shared) {
      shared.watchers.add(watcher);
      if (shared.failed) {
        shared.close();
        start(host, shared, projectId);
      } else if (shared.last) listener(shared.last.value);
    } else {
      shared = { watchers: new Set([watcher]), projectId, failed: false, close: () => {} };
      hosts.set(key, shared);
      start(host, shared, projectId);
    }
    const current = shared;
    return () => {
      if (!current.watchers.delete(watcher)) return;
      if (current.watchers.size === 0) {
        hosts.delete(key);
        current.close();
        return;
      }
      // The project the subscription was made with may be gone: move to one still watching.
      const projects = [...current.watchers].map((other) => other.projectId);
      if (!projects.includes(current.projectId)) {
        current.close();
        start(host, current, projects[0]!);
      }
    };
  };
}
