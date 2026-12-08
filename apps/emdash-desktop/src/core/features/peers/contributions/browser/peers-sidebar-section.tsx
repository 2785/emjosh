import { MicroLabel } from '@emdash/ui/react/primitives';
import { ChevronDown, ChevronRight, ExternalLink } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from '@core/primitives/navigation/browser/navigation-hooks';
import { cn } from '@core/primitives/styling/browser/cn';
import type { PeerOverview, PeerWorkspaceSummary } from '../../api';
import { usePeerOverview } from '../../api/browser/peer-overview-store';
import { peerWorkspaceViewDef } from '../views';

const STATUS_COLOR: Record<string, string> = {
  working: '#3e63dd',
  completed: '#30a46c',
  error: '#e5484d',
  'waiting-input': '#e0a100',
  'awaiting-input': '#e0a100',
};

function useOpenPeer() {
  const { navigate } = useNavigate();
  return (computerId: string, workspaceId?: string) =>
    navigate(peerWorkspaceViewDef({ computerId, workspaceId }));
}

function WorkspaceRow({
  computerId,
  workspace,
}: {
  computerId: string;
  workspace: PeerWorkspaceSummary;
}) {
  const open = useOpenPeer();
  return (
    <button
      type="button"
      className="flex w-full min-w-0 cursor-pointer items-center gap-2 rounded-md px-2 py-1 text-left text-sm text-foreground-muted hover:bg-background-quaternary hover:text-foreground"
      onClick={() => open(computerId, workspace.id)}
      title={`${workspace.projectName}${workspace.branch ? ` · ${workspace.branch}` : ''}`}
    >
      <span
        className="size-1.5 shrink-0 rounded-full"
        style={{ background: STATUS_COLOR[workspace.agentStatus ?? ''] ?? 'var(--color-border)' }}
      />
      <span className="min-w-0 flex-1 truncate">{workspace.name}</span>
      <span className="shrink-0 truncate text-xs text-foreground-passive">
        {workspace.projectName}
      </span>
    </button>
  );
}

function ComputerGroup({ overview }: { overview: PeerOverview }) {
  const open = useOpenPeer();
  const [collapsed, setCollapsed] = useState(false);
  const { computer } = overview;
  const workspaces = overview.workspaces.filter((workspace) => !workspace.archived);
  return (
    <div className="mb-2 overflow-hidden rounded-lg border" style={{ borderColor: computer.color }}>
      <div
        className="flex h-7 items-center gap-1.5 px-2 text-xs font-semibold text-white"
        style={{ background: computer.color }}
      >
        <button
          type="button"
          className="flex min-w-0 flex-1 cursor-pointer items-center gap-1 text-left"
          onClick={() => setCollapsed((value) => !value)}
          aria-expanded={!collapsed}
        >
          {collapsed ? <ChevronRight className="size-3.5" /> : <ChevronDown className="size-3.5" />}
          <span className="truncate">{computer.name}</span>
          <span className="shrink-0 font-normal opacity-80">
            {overview.reachable ? `${workspaces.length}` : 'offline'}
          </span>
        </button>
        <button
          type="button"
          className="cursor-pointer opacity-90 hover:opacity-100"
          title={`Open ${computer.name}'s app in its own window`}
          aria-label={`Open ${computer.name}`}
          onClick={() => open(computer.id)}
        >
          <ExternalLink className="size-3.5" />
        </button>
      </div>
      {!collapsed && (
        <div className={cn('max-h-56 overflow-y-auto p-1')}>
          {!overview.reachable && (
            <p className="px-2 py-1 text-xs text-foreground-passive">{overview.error}</p>
          )}
          {overview.reachable && workspaces.length === 0 && (
            <p className="px-2 py-1 text-xs text-foreground-passive">No open workspaces.</p>
          )}
          {workspaces.map((workspace) => (
            <WorkspaceRow key={workspace.id} computerId={computer.id} workspace={workspace} />
          ))}
        </div>
      )}
    </div>
  );
}

/** The workspaces on the user's other computers, each computer in its own colour. */
export function PeersSidebarSection() {
  const { computers } = usePeerOverview();
  if (computers.length === 0) return null;
  return (
    <div className="shrink-0 px-2 pb-2">
      <MicroLabel className="block px-3 pb-1.5 font-medium text-foreground-tertiary-passive">
        Other computers
      </MicroLabel>
      {computers.map((overview) => (
        <ComputerGroup key={overview.computer.id} overview={overview} />
      ))}
    </div>
  );
}
