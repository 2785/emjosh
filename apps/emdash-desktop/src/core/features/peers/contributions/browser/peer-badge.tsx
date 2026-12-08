import { usePeerOverview } from '../../api/browser/peer-overview-store';

/** The name of a paired computer, in its colour, for a project that lives on it. */
export function PeerBadge({ connectionId }: { connectionId: string | null }) {
  const { computers } = usePeerOverview();
  if (!connectionId?.startsWith('peer-')) return null;
  const computer = computers.find(
    (entry) => `peer-${entry.computer.id}` === connectionId
  )?.computer;
  if (!computer) return null;
  return (
    <span
      className="shrink-0 rounded px-1 text-[10px] leading-4 font-semibold text-white"
      style={{ background: computer.color }}
      title={`On ${computer.name}`}
    >
      {computer.name}
    </span>
  );
}
