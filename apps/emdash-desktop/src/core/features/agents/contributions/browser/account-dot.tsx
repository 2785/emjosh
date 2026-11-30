import { accountColor } from '@core/primitives/agent-accounts/api/agent-accounts';
import { cn } from '@core/primitives/styling/browser/cn';

/** A small coloured dot marking an agent account, the same colour wherever the account shows. */
export function AccountDot({
  providerId,
  accountId,
  className,
}: {
  providerId: string;
  accountId: string;
  className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      className={cn('inline-block size-2 shrink-0 rounded-full', className)}
      style={{ backgroundColor: accountColor(providerId, accountId) }}
    />
  );
}
