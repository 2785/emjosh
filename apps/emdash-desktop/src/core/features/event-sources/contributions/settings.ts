import { z } from 'zod';
import { defineSettingsContribution } from '@core/primitives/settings/api';

export const eventSourceConfigSchema = z.object({
  name: z.string().trim().min(1).max(60),
  command: z.string().trim().min(1).max(2000),
  enabled: z.boolean(),
});
export type EventSourceConfig = z.infer<typeof eventSourceConfigSchema>;

export type EventSourcesSettings = { sources: EventSourceConfig[] };

export const eventSourcesSettingsContribution = defineSettingsContribution<
  'eventSources',
  EventSourcesSettings
>({
  key: 'eventSources',
  schema: z.object({ sources: z.array(eventSourceConfigSchema).max(20) }),
  defaults: { sources: [] },
});
