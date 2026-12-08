import type { ContractClient } from '@emdash/wire/rpc';
import { domainClient } from '@core/primitives/wire/browser/connection';
import { peersContract, peersDomain } from '../contract';

export type PeersClient = ContractClient<typeof peersContract>;

export function getPeersClient(): Promise<PeersClient> {
  return domainClient<PeersClient>(peersDomain, peersContract);
}
