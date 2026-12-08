import type { Readable, Writable } from 'node:stream';
import type {
  CancelNotification,
  Client,
  CreateTerminalRequest,
  CloseSessionRequest,
  CloseSessionResponse,
  InitializeRequest,
  InitializeResponse,
  LoadSessionRequest,
  LoadSessionResponse,
  NewSessionRequest,
  NewSessionResponse,
  PromptRequest,
  PromptResponse,
  SetSessionConfigOptionRequest,
  SetSessionConfigOptionResponse,
  SetSessionModeRequest,
  SetSessionModeResponse,
} from '@agentclientprotocol/sdk';
import { definePluginCapability } from '@emdash/shared/plugins';
import z from 'zod';
import type { EnrichHook } from '#primitives/acp-transcript/api';
import type { CommandSpec } from '#primitives/exec/api';

export type AcpSpawnContext = {
  /** Absolute path to the worktree / task directory. */
  cwd: string;
  /** Environment variables to pass to the spawned process. */
  env: Record<string, string>;
  /** Absolute path to the resolved host CLI binary (mirrors prompt's CommandContext.cli). */
  cli: string;
  /**
   * The host app's instructions for its MCP tools, set when the app serves them. Agents that
   * don't read MCP server instructions should pass these to the model themselves.
   */
  controlInstructions?: string;
};

export type AcpSpawnResult = {
  command: string;
  args: string[];
  env?: Record<string, string>;
};

/** Stdio of a process the APP has already spawned and owns. */
export interface AcpProcessIo {
  stdin: Writable;
  stdout: Readable;
}

/**
 * Narrow agent surface the manager calls. ClientSideConnection satisfies this
 * structurally — only the methods emdash actually uses are required here.
 */
export interface AcpAgentApi {
  /**
   * Aborts when the connection closes. The SDK rejects a request made after that without
   * writing it, so a prompt sent while this is aborted never reached the agent.
   */
  readonly signal?: AbortSignal;
  initialize(params: InitializeRequest): Promise<InitializeResponse>;
  newSession(params: NewSessionRequest): Promise<NewSessionResponse>;
  /** Optional — only available when the agent advertises the `loadSession` capability. */
  loadSession?(params: LoadSessionRequest): Promise<LoadSessionResponse>;
  prompt(params: PromptRequest): Promise<PromptResponse>;
  cancel(params: CancelNotification): Promise<void>;
  /** Optional — only available when the agent advertises the `setSessionConfigOption` capability. */
  setSessionConfigOption?(
    params: SetSessionConfigOptionRequest
  ): Promise<SetSessionConfigOptionResponse>;
  /** Optional — only available when the agent advertises the `session.setMode` capability. */
  setSessionMode?(params: SetSessionModeRequest): Promise<SetSessionModeResponse>;
  /** Optional — only available when the agent advertises the `session.close` capability. */
  closeSession?(params: CloseSessionRequest): Promise<CloseSessionResponse | void>;
  /** ACP extension request (method names start with `_`), e.g. `_session/steering`. */
  extMethod?(method: string, params: Record<string, unknown>): Promise<Record<string, unknown>>;
}

/** The manager supplies this factory; the plugin forwards it into ClientSideConnection. */
export type AcpClientFactory = (agent: AcpAgentApi) => Client;

export interface IAcpBehavior {
  /**
   * Pure description of how to spawn the agent adapter process.
   * The APP spawns it and retains the ChildProcess handle for graceful cleanup.
   */
  buildSpawn(ctx: AcpSpawnContext): AcpSpawnResult;

  /**
   * Wrap an app-owned process's stdio into an ACP client connection.
   * The plugin owns adapter/SDK wiring; the app owns the process lifecycle.
   */
  connect(io: AcpProcessIo, toClient: AcpClientFactory): AcpAgentApi;

  /**
   * Optional enrichment hook run in the main process after baseline ACP
   * SessionUpdate decoding. Receives the already-decoded NormalizedEvent and
   * the original raw SessionUpdate so implementations can promote vendor-specific
   * `_meta` fields (e.g. `_meta.claudeCode.parentToolUseId`) into first-class
   * normalized fields such as `parentToolCallId`.
   *
   * Omit for standard-ACP passthrough — the core reducer handles baseline decoding.
   */
  enrich?: EnrichHook;

  /**
   * `enrich` marks the end of each agent-initiated turn (an `agent_turn_end` event, or a `usage`
   * event with `endsAgentTurn`), so the runtime ends those turns on it rather than after a short
   * silence.
   */
  reportsAgentTurnEnd?: boolean;

  /**
   * A prompted turn's response arrives only after every background agent launched in it has
   * finished, so the runtime marks them completed when the turn ends.
   */
  holdsTurnsForBackgroundAgents?: boolean;

  /**
   * Provider extension capabilities the client advertises, sent as `clientCapabilities._meta`
   * at initialize. The provider's `connect` must handle whatever they cause the agent to send.
   */
  clientCapabilitiesMeta?: Record<string, unknown>;

  /** Recognize provider-specific proof that session/load's requested session is missing. */
  isSessionNotFound?(error: unknown, sessionId: string): boolean;

  /** Adapt provider terminal semantics; omitted means literal executable + argv. */
  terminalCommand?(request: Pick<CreateTerminalRequest, 'command' | 'args'>): CommandSpec;
}

/**
 * Describes whether a provider supports the Agent Client Protocol (ACP) transport.
 * Defaults to `{ kind: 'none' }` so existing plugins need not declare it.
 */
export const acpCapability = definePluginCapability<IAcpBehavior>()(
  'acp',
  z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('none') }),
    z.object({ kind: z.literal('supported') }),
  ]),
  { kind: 'none' },
  {
    requiresBehavior: (descriptor) => descriptor.kind === 'supported',
  }
);
