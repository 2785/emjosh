import type { AcpAgentApi } from '@emdash/core/services/agent-plugins/api/plugins';
import { override } from '../../helpers/override';

/**
 * Claude Code cuts long MCP server instructions short, so the host's also go into the system
 * prompt through the adapter's `_meta.systemPrompt.append`.
 */
export function withHostInstructions(
  agent: AcpAgentApi,
  instructions: () => string | undefined
): AcpAgentApi {
  const withAppend = <T extends { _meta?: Record<string, unknown> | null }>(params: T): T => {
    const append = instructions();
    if (!append) return params;
    const systemPrompt = (params._meta?.systemPrompt ?? {}) as Record<string, unknown>;
    return { ...params, _meta: { ...params._meta, systemPrompt: { ...systemPrompt, append } } };
  };
  const loadSession = agent.loadSession?.bind(agent);
  return override(agent, {
    newSession: (params) => agent.newSession(withAppend(params)),
    ...(loadSession && { loadSession: (params) => loadSession(withAppend(params)) }),
  });
}
