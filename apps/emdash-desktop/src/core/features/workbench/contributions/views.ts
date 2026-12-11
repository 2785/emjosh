import { z } from 'zod';
import { workbenchLayout } from '@core/primitives/layouts/api';
import { defineView } from '@core/primitives/views/api';

export const homeViewDef = defineView({
  id: 'home',
  params: z.object({}),
  layout: workbenchLayout,
  telemetryEvent: 'home_viewed',
});

/** Every workspace at a glance: what needs you, the initiatives, and the standalone ones. */
export const overviewViewDef = defineView({
  id: 'overview',
  params: z.object({}),
  layout: workbenchLayout,
});
