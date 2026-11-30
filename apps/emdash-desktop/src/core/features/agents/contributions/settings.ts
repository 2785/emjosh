import { asAgentProviderId, type AgentProviderId } from '@emdash/plugins/agents/types';
import { z } from 'zod';
import type { AgentAccounts } from '@core/primitives/agent-accounts/api/agent-accounts';
import { defineSettingsContribution } from '@core/primitives/settings/api';

export const DEFAULT_AGENT_ID = asAgentProviderId('claude');

const defaultAgentSchema = z
  .string()
  .trim()
  .min(1)
  .transform(asAgentProviderId)
  .optional()
  .default(DEFAULT_AGENT_ID);

export const defaultAgentSettingsContribution = defineSettingsContribution<
  'defaultAgent',
  AgentProviderId
>({
  key: 'defaultAgent',
  schema: defaultAgentSchema,
  defaults: DEFAULT_AGENT_ID,
});

const agentAccountSchema = z.object({
  id: z.string().regex(/^[a-z0-9][a-z0-9-]{0,39}$/),
  name: z.string().trim().min(1).max(40),
  env: z.record(z.string(), z.string()),
});

export const agentAccountsSettingsContribution = defineSettingsContribution<
  'agentAccounts',
  AgentAccounts
>({
  key: 'agentAccounts',
  schema: z.record(z.string(), z.array(agentAccountSchema)),
  defaults: {},
});
