import { z } from 'zod';
import { workbenchLayout } from '@core/primitives/layouts/api';
import { defineView } from '@core/primitives/views/api';

/** Another computer's Emjosh, shown in this window's main area on one of its workspaces. */
export const peerWorkspaceViewDef = defineView({
  id: 'peerWorkspace',
  params: z.object({
    computerId: z.string(),
    workspaceId: z.string().optional(),
  }),
  layout: workbenchLayout,
});
