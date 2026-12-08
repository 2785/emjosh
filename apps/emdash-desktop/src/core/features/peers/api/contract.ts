import { defineContract, procedure } from '@emdash/wire/rpc';
import { z } from 'zod';

/** Distinct, readable on light and dark: the colours that tell the user's computers apart. */
export const PEER_COLORS = [
  '#3e63dd', // blue
  '#e0a100', // amber
  '#8e4ec6', // purple
  '#12a594', // teal
  '#f76b15', // orange
  '#d6409f', // pink
] as const;

export const peerColor = (colorIndex: number): string =>
  PEER_COLORS[colorIndex % PEER_COLORS.length]!;

export type PeerComputer = {
  id: string;
  name: string;
  url: string;
  color: string;
};

export type PeerWorkspaceSummary = {
  id: string;
  name: string;
  projectId: string;
  projectName: string;
  branch: string | null;
  agentStatus: string | null;
  lastActivityAt: string | null;
  archived: boolean;
  label?: string;
};

/** One paired computer and what is running on it right now. */
export type PeerOverview = {
  computer: PeerComputer;
  /** False when it could not be reached (asleep, off the tailnet, remote control off). */
  reachable: boolean;
  error?: string;
  workspaces: PeerWorkspaceSummary[];
};

/** What a webview needs to show another computer's app. */
export type PeerEmbed = {
  partition: string;
  url: string;
  computer: PeerComputer;
  /** The workspace's name when one was asked for. */
  workspaceName?: string;
};

export const peersDomain = 'peers' as const;

/** The user's other computers running this app, reached over Tailscale through remote control. */
export const peersContract = defineContract({
  /** This computer's name, as the others see it. */
  computerName: procedure({ input: z.void(), output: z.string() }),
  setComputerName: procedure({ input: z.object({ name: z.string() }), output: z.string() }),
  list: procedure({ input: z.void(), output: z.custom<PeerComputer[]>() }),
  overview: procedure({ input: z.void(), output: z.custom<PeerOverview[]>() }),
  /** Pairs with a computer using the code its remote control settings show. */
  pair: procedure({
    input: z.object({
      url: z.string().min(1),
      code: z.string().min(1),
      name: z.string().optional(),
    }),
    output: z.custom<PeerComputer>(),
  }),
  remove: procedure({ input: z.object({ id: z.string() }), output: z.void() }),
  /**
   * Readies a webview onto that computer's app (signed in, in its own partition) and returns what
   * to load: its workspace when one is given, its app's home otherwise.
   */
  embed: procedure({
    input: z.object({ id: z.string(), workspaceId: z.string().optional() }),
    output: z.custom<PeerEmbed>(),
  }),
  rename: procedure({
    input: z.object({ id: z.string(), name: z.string().min(1) }),
    output: z.void(),
  }),
});
