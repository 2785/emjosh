import { defineVersionedSchema } from '@emdash/core/primitives/versioned-schema/api';
import { z } from 'zod';
import { defineMemento } from '@core/primitives/mementos/api';
import { appSubject } from '@core/primitives/subjects/api';

const workbenchSidebarV1Schema = z.object({
  version: z.literal('1'),
  expandedProjectIds: z.array(z.string()),
  projectOrder: z.array(z.string()),
  taskOrderByProject: z.record(z.string(), z.array(z.string())),
  taskSortBy: z.enum(['created-at', 'updated-at']),
  /**
   * 'none' lists every task in one list instead of under its project; 'initiative' groups that
   * list by initiative.
   */
  groupBy: z.enum(['project', 'initiative', 'none']).default('project'),
});

export const workbenchSidebarSchema = defineVersionedSchema()
  .initial('1', workbenchSidebarV1Schema)
  .build();

export type WorkbenchSidebarState = typeof workbenchSidebarSchema.Type;

export const workbenchSidebarMemento = defineMemento({
  id: 'workbench.sidebar',
  subject: appSubject,
  schema: workbenchSidebarSchema,
  default: {
    version: '1' as const,
    expandedProjectIds: [],
    projectOrder: [],
    taskOrderByProject: {},
    taskSortBy: 'created-at' as const,
    groupBy: 'project' as const,
  },
});

const workbenchPanelLayoutsV1Schema = z.object({
  version: z.literal('1'),
  layouts: z.record(z.string(), z.string()),
});

export const workbenchPanelLayoutsSchema = defineVersionedSchema()
  .initial('1', workbenchPanelLayoutsV1Schema)
  .build();
export type WorkbenchPanelLayoutsState = typeof workbenchPanelLayoutsSchema.Type;

export const workbenchPanelLayoutsMemento = defineMemento({
  id: 'workbench.panel-layouts',
  subject: appSubject,
  schema: workbenchPanelLayoutsSchema,
  default: {
    version: '1' as const,
    layouts: {},
  },
});

// The navigation and history mementos moved into the navigation primitive:
// @core/primitives/navigation/api/mementos.

const overviewParkedV1Schema = z.object({
  version: z.literal('1'),
  /** Per workspace, the requests that had landed when the user parked it. */
  parked: z.record(z.string(), z.array(z.string())),
});

export const overviewParkedSchema = defineVersionedSchema()
  .initial('1', overviewParkedV1Schema)
  .build();

export const overviewParkedMemento = defineMemento({
  id: 'workbench.overview-parked',
  subject: appSubject,
  schema: overviewParkedSchema,
  default: {
    version: '1' as const,
    parked: {},
  },
});
