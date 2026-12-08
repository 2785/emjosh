import type {
  CreateTerminalRequest,
  CreateTerminalResponse,
  RequestPermissionRequest,
  RequestPermissionResponse,
  SessionNotification,
} from '@agentclientprotocol/sdk';
import type { Logger } from '@emdash/shared/logger';
import type { NormalizedEvent } from '#runtimes/acp/api';
import type { InboundRouter } from '#runtimes/acp/node/agent-ports/agent-client';
import type { AcpConnectionContext } from '#runtimes/acp/node/connection/source';

export interface SessionRouteTarget {
  onSessionUpdate(
    conversationId: string,
    connection: AcpConnectionContext,
    params: SessionNotification,
    event: NormalizedEvent
  ): void;
  onPermissionRequest(
    conversationId: string,
    connection: AcpConnectionContext,
    params: RequestPermissionRequest
  ): Promise<RequestPermissionResponse>;
  onCreateTerminal(
    conversationId: string,
    connection: AcpConnectionContext,
    params: CreateTerminalRequest
  ): Promise<CreateTerminalResponse>;
}

type HeldUpdate = [AcpConnectionContext, SessionNotification, NormalizedEvent];

/** A `session/new` in flight on a process owner; see `SessionRouter.beginNew`. */
export interface PendingNewSession {
  /** Routes the answered id to `conversationId`, then delivers the updates held for it. */
  claim(acpSessionId: string, conversationId: string): void;
  /** The request is over (answered, failed or abandoned). Idempotent. */
  end(): void;
}

/** Updates held per process owner while a `session/new` is unanswered. */
const HELD_UPDATE_LIMIT = 256;

export class SessionRouter implements InboundRouter {
  private readonly routes = new Map<string, Map<string, string>>();
  private readonly loadingConversationByOwner = new Map<string, string>();
  private readonly pendingNew = new Map<string, { count: number; held: HeldUpdate[] }>();
  /** Session ids that sent updates during a load without being the loaded session's route. */
  private readonly loadStrays = new Map<string, Set<string>>();

  constructor(
    private readonly target: SessionRouteTarget,
    private readonly logger: Logger
  ) {}

  onSessionUpdate(
    connection: AcpConnectionContext,
    params: SessionNotification,
    event: NormalizedEvent
  ): void {
    const processOwner = routeOwnerId(connection.key, connection.generation);
    const conversationId = this.resolveConversationForSession(processOwner, params.sessionId);
    if (!conversationId) {
      // An agent may send on a new session before its `session/new` answer names the id.
      const pending = this.pendingNew.get(processOwner);
      if (pending && pending.held.length < HELD_UPDATE_LIMIT) {
        pending.held.push([connection, params, event]);
        return;
      }
      this.logger.warn('SessionManager: sessionUpdate for unknown sessionId', {
        processOwner,
        sessionId: params.sessionId,
      });
      return;
    }
    this.target.onSessionUpdate(conversationId, connection, params, event);
  }

  onPermissionRequest(
    connection: AcpConnectionContext,
    params: RequestPermissionRequest
  ): Promise<RequestPermissionResponse> {
    const conversationId = this.resolveConversationForSession(
      routeOwnerId(connection.key, connection.generation),
      params.sessionId
    );
    if (!conversationId) return Promise.resolve({ outcome: { outcome: 'cancelled' } });
    return this.target.onPermissionRequest(conversationId, connection, params);
  }

  onCreateTerminal(
    connection: AcpConnectionContext,
    params: CreateTerminalRequest
  ): Promise<CreateTerminalResponse> {
    const conversationId = this.resolveConversationForSession(
      routeOwnerId(connection.key, connection.generation),
      params.sessionId
    );
    if (!conversationId) {
      throw new Error(`SessionManager: no conversation for ACP sessionId ${params.sessionId}`);
    }
    return this.target.onCreateTerminal(conversationId, connection, params);
  }

  register(processOwner: string, acpSessionId: string, conversationId: string): void {
    let bySession = this.routes.get(processOwner);
    if (!bySession) {
      bySession = new Map();
      this.routes.set(processOwner, bySession);
    }
    bySession.set(acpSessionId, conversationId);
  }

  unregister(processOwner: string, conversationId: string): void {
    if (this.loadingConversationByOwner.get(processOwner) === conversationId) {
      this.loadingConversationByOwner.delete(processOwner);
      this.loadStrays.delete(processOwner);
    }
    const bySession = this.routes.get(processOwner);
    if (!bySession) return;
    for (const [sessionId, mappedConversationId] of bySession) {
      if (mappedConversationId === conversationId) bySession.delete(sessionId);
    }
    if (bySession.size === 0) this.routes.delete(processOwner);
  }

  beginLoad(processOwner: string, acpSessionId: string, conversationId: string): () => void {
    if (this.loadingConversationByOwner.has(processOwner)) {
      throw new Error(`SessionManager: ACP load already active for process owner ${processOwner}`);
    }
    this.loadingConversationByOwner.set(processOwner, conversationId);
    this.loadStrays.delete(processOwner);
    this.register(processOwner, acpSessionId, conversationId);
    let ended = false;
    return () => {
      if (ended) return;
      ended = true;
      if (this.loadingConversationByOwner.get(processOwner) === conversationId) {
        this.loadingConversationByOwner.delete(processOwner);
        this.loadStrays.delete(processOwner);
      }
    };
  }

  /**
   * A `session/new` is about to be sent on `processOwner`. While any is unanswered, updates on
   * ids nobody owns are held; each answer claims those on its id, and what is left when none is
   * pending is dropped. Nothing is ever adopted by another conversation.
   */
  beginNew(processOwner: string): PendingNewSession {
    let pending = this.pendingNew.get(processOwner);
    if (!pending) {
      pending = { count: 0, held: [] };
      this.pendingNew.set(processOwner, pending);
    }
    const state = pending;
    state.count++;
    let ended = false;
    const end = () => {
      if (ended) return;
      ended = true;
      if (--state.count > 0 || this.pendingNew.get(processOwner) !== state) return;
      this.pendingNew.delete(processOwner);
      if (state.held.length === 0) return;
      this.logger.warn('SessionManager: dropped updates held for new sessions', {
        processOwner,
        sessionIds: [...new Set(state.held.map(([, params]) => params.sessionId))],
      });
    };
    return {
      claim: (acpSessionId, conversationId) => {
        const own = ended ? [] : state.held.filter(([, p]) => p.sessionId === acpSessionId);
        state.held = state.held.filter((update) => !own.includes(update));
        this.register(processOwner, acpSessionId, conversationId);
        end();
        for (const [c, p, e] of own) this.onSessionUpdate(c, p, e);
      },
      end,
    };
  }

  /** Ids that sent updates during the current load on `processOwner` without a route. */
  strayLoadSessionIds(processOwner: string): string[] {
    return [...(this.loadStrays.get(processOwner) ?? [])];
  }

  hasRoutesFor(conversationId: string): boolean {
    for (const bySession of this.routes.values()) {
      if ([...bySession.values()].includes(conversationId)) return true;
    }
    return false;
  }

  isLoadingConversation(conversationId: string): boolean {
    return [...this.loadingConversationByOwner.values()].includes(conversationId);
  }

  invalidate(processOwner: string): void {
    this.routes.delete(processOwner);
    this.loadingConversationByOwner.delete(processOwner);
    this.loadStrays.delete(processOwner);
    this.pendingNew.delete(processOwner);
  }

  /**
   * An unknown id is never adopted, not even by a conversation being loaded: it may be another
   * conversation's new session. ACP replays a load on the requested id.
   */
  private resolveConversationForSession(processOwner: string, acpSessionId: string): string | null {
    const route = this.routes.get(processOwner)?.get(acpSessionId);
    if (route) return route;
    if (this.loadingConversationByOwner.has(processOwner)) {
      let strays = this.loadStrays.get(processOwner);
      if (!strays) {
        strays = new Set();
        this.loadStrays.set(processOwner, strays);
      }
      strays.add(acpSessionId);
    }
    return null;
  }
}

export function routeOwnerId(key: string, generation: number): string {
  return `${key}:${generation}`;
}
