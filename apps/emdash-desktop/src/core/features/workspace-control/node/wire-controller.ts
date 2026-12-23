import { createController, type Controller } from '@emdash/wire/rpc';
import { getEventSources } from '@core/features/event-sources/api/node/registry';
import { type AgentConnection, workspaceControlContract } from '../api/contract';
import { getWorkspaceSearch } from './workspace-search-registry';
import type { WorkspaceSearchService } from './workspace-search-service';

export function createWorkspaceControlWireController(
  connection: () => AgentConnection,
  search: () => WorkspaceSearchService | null = getWorkspaceSearch
): Controller {
  const requireSearch = () => {
    const service = search();
    if (!service) throw new Error('Workspace search is not available.');
    return service;
  };
  return createController(workspaceControlContract, {
    connection: async () => connection(),
    eventSourceStatuses: async () => getEventSources()?.statuses() ?? [],
    searchWorkspaces: async ({ query }) => requireSearch().search(query),
    startWorkspaceAsk: async ({ query }) => ({ runId: requireSearch().startAsk(query) }),
    workspaceAskStatus: async ({ runId }) => requireSearch().askStatus(runId),
    cancelWorkspaceAsk: async ({ runId }) => requireSearch().cancelAsk(runId),
  });
}
