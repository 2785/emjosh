import { openExternal } from '@core/primitives/desktop-host/browser/host-client';
import { cn } from '@core/primitives/styling/browser/cn';
import { prReference, prState, type PrState, type PrStateInput } from '../../api/pr-state';
import { StatusIcon } from './pr-status-icon';

const TONES: Record<PrState['tone'], string> = {
  merged: 'bg-purple-500/15 text-foreground-merged',
  error: 'bg-red-500/15 text-foreground-error',
  warning: 'bg-amber-500/15 text-amber-500',
  success: 'bg-emerald-500/15 text-foreground-success',
  muted: 'bg-background-2 text-foreground-muted',
};

/** A pull request's number and state in the state's colour. */
export function PrStateChip({
  pr,
  showLabel = true,
  opensOnClick = false,
  className,
}: {
  pr: PrStateInput & { url: string; identifier: string | null };
  showLabel?: boolean;
  /** Opens the request on its forge; off where a surrounding control handles the click. */
  opensOnClick?: boolean;
  className?: string;
}) {
  const state = prState(pr);
  return (
    <span
      className={cn(
        'inline-flex h-5 shrink-0 items-center gap-1 rounded-md px-1.5 text-xs leading-none font-medium tabular-nums',
        TONES[state.tone],
        opensOnClick && 'cursor-pointer hover:underline',
        className
      )}
      title={`${prReference(pr)} ${state.label}`}
      onClick={
        opensOnClick
          ? (event) => {
              event.stopPropagation();
              void openExternal(pr.url);
            }
          : undefined
      }
    >
      <StatusIcon className="size-3 text-current" pr={pr} disableTooltip />
      <span>{prReference(pr)}</span>
      {showLabel && <span>{state.label}</span>}
    </span>
  );
}
