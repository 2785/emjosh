import { accountColor } from '@core/primitives/agent-accounts/api/agent-accounts';
import { cn } from '@core/primitives/styling/browser/cn';

/** A small coloured dot marking an agent account, the same colour wherever the account shows. */
export function AccountDot({
  providerId,
  accountId,
  label,
  className,
}: {
  providerId: string;
  accountId: string;
  /** What hovering the dot says: which account it is, and that it decides who is billed. */
  label?: string;
  className?: string;
}) {
  return (
    <span
      title={label}
      aria-hidden={label ? undefined : 'true'}
      aria-label={label}
      role={label ? 'img' : undefined}
      className={cn('inline-block size-2 shrink-0 rounded-full', className)}
      style={{ backgroundColor: accountColor(providerId, accountId) }}
    />
  );
}
