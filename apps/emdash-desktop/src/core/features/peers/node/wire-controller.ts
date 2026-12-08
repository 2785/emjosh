import { createController, type Controller } from '@emdash/wire/rpc';
import {
  peersContract,
  type PeerComputer,
  type PeerEmbed,
  type PeerOverview,
} from '../api/contract';

/** What the controller needs from the host's peer service. */
export type PeersOperations = {
  computerName(): Promise<string>;
  setComputerName(name: string): Promise<string>;
  list(): Promise<PeerComputer[]>;
  overview(): Promise<PeerOverview[]>;
  pair(input: { url: string; code: string; name?: string }): Promise<PeerComputer>;
  remove(id: string): Promise<void>;
  rename(id: string, name: string): Promise<void>;
  embed(id: string, workspaceId?: string): Promise<PeerEmbed>;
};

export function createPeersWireController(operations: PeersOperations): Controller {
  return createController(peersContract, {
    computerName: () => operations.computerName(),
    setComputerName: ({ name }) => operations.setComputerName(name),
    list: () => operations.list(),
    overview: () => operations.overview(),
    pair: (input) => operations.pair(input),
    remove: ({ id }) => operations.remove(id),
    rename: ({ id, name }) => operations.rename(id, name),
    embed: ({ id, workspaceId }) => operations.embed(id, workspaceId),
  });
}
