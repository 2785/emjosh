import { usePeerOverview } from '../../api/browser/peer-overview-store';

/** Heads the part of the sidebar that lists a paired computer's projects and workspaces. */
export function PeerSidebarHeader({ host }: { host: string }) {
  const { computers } = usePeerOverview();
  const entry = computers.find((candidate) => `peer-${candidate.computer.id}` === host);
  const color = entry?.computer.color ?? '#6b7280';
  return (
    <div
      className="flex h-full items-center gap-2 px-3 text-xs font-semibold text-white"
      style={{ background: color }}
      title={entry?.reachable === false ? entry.error : undefined}
    >
      <span className="truncate">{entry?.computer.name ?? 'Other computer'}</span>
      {entry && !entry.reachable && <span className="font-normal opacity-80">offline</span>}
    </div>
  );
}
