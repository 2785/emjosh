import { MicroLabel } from '@emdash/ui/react/primitives';
import { observer } from 'mobx-react-lite';
import { getSidebarStore } from '@core/features/workbench/contributions/browser/app-stores';
import { cn } from '@core/primitives/styling/browser/cn';
import { SidebarPinnedTaskList } from './pinned-task-list';
import { ProjectsGroupLabel } from './projects-group-label';
import { SidebarGroup, SidebarGroupContent, SidebarMenu } from './sidebar-primitives';
import { SidebarVirtualList } from './sidebar-virtual-list';

function Column({
  title,
  rows,
  tinted,
  children,
}: {
  title: string;
  rows: Parameters<typeof SidebarVirtualList>[0]['rows'];
  /** A slightly different shade, to tell the columns apart. */
  tinted?: boolean;
  children?: React.ReactNode;
}) {
  return (
    <div
      className={cn(
        'flex min-h-0 min-w-0 flex-1 flex-col',
        tinted && 'border-r border-border bg-foreground/[0.04]'
      )}
    >
      <div className="flex h-8 shrink-0 items-center px-5">
        <MicroLabel className="font-medium text-foreground-tertiary-passive">{title}</MicroLabel>
      </div>
      {children}
      <SidebarGroup className="mb-0 flex min-h-0 flex-1 flex-col">
        <SidebarGroupContent className="flex min-h-0 flex-1 flex-col">
          <SidebarMenu className="flex min-h-0 flex-1 flex-col">
            <SidebarVirtualList rows={rows} />
          </SidebarMenu>
        </SidebarGroupContent>
      </SidebarGroup>
    </div>
  );
}

/**
 * The sidebar's expanded view: initiatives (each with its first few workspaces) in one column,
 * standalone workspaces in the other, under the usual sort and add controls.
 */
export const ExpandedColumns = observer(function ExpandedColumns() {
  const { initiatives, standalone } = getSidebarStore().columnRows;
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <ProjectsGroupLabel />
      <div className="flex min-h-0 flex-1">
        <Column title="Initiatives" rows={initiatives} tinted />
        <Column title="Workspaces" rows={standalone}>
          <SidebarPinnedTaskList />
        </Column>
      </div>
    </div>
  );
});
