import type { Project } from '@core/primitives/projects/api';

type PeerProjectsProvider = () => Promise<Project[]>;

let provider: PeerProjectsProvider | undefined;

/** The host registers how to list the projects of the user's other computers. */
export function setPeerProjectsProvider(next: PeerProjectsProvider | undefined): void {
  provider = next;
}

/** Projects on the user's other computers, as this app shows them (on a remote host each). */
export async function listPeerProjects(): Promise<Project[]> {
  if (!provider) return [];
  try {
    return await provider();
  } catch {
    return [];
  }
}
