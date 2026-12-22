import { Tooltip } from '@emdash/ui/react/primitives';
import { openExternal } from '@core/primitives/desktop-host/browser/host-client';
import { cn } from '@core/primitives/styling/browser/cn';
import { prName, prState, type PrStateInput } from '../../api/pr-state';
import { StatusIcon } from './pr-status-icon';

/** A pull request as its state icon: hover names it, click opens it. */
export function PrIcon({
  pr,
  className,
}: {
  pr: PrStateInput & { url: string; identifier: string | null };
  className?: string;
}) {
  const { label, problem } = prState(pr);
  const name = `${prName(pr)} · ${label}`;
  return (
    <Tooltip.Root>
      <Tooltip.Trigger
        render={
          // A span, since rows and cards that show it are themselves buttons.
          <span
            role="link"
            aria-label={name}
            className={cn('inline-flex shrink-0 cursor-pointer rounded p-0.5', className)}
            onMouseDown={(event) => event.stopPropagation()}
            onClick={(event) => {
              event.stopPropagation();
              void openExternal(pr.url);
            }}
          />
        }
      >
        <StatusIcon
          className={cn(
            'size-3.5',
            problem === 'error' && 'text-foreground-error',
            problem === 'warning' && 'text-amber-500'
          )}
          pr={pr}
          disableTooltip
        />
      </Tooltip.Trigger>
      <Tooltip.Content>{name}</Tooltip.Content>
    </Tooltip.Root>
  );
}
