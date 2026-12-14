import type { Clock, NotificationDeliveryBatch, TimerHandle } from '../api/ports';

/** Banners shown one by one within a window before the rest are held and merged. */
export const BURST_FREE_DELIVERIES = 3;
export const BURST_WINDOW_MS = 10_000;
/** How long a held banner waits for more to join it, and the longest it waits overall. */
export const BURST_HOLD_MS = 4_000;
export const BURST_MAX_HOLD_MS = 15_000;

/**
 * Keeps a flood of banners (a dozen agents finishing together) from becoming a dozen banners:
 * the first few go out as they come, the rest are merged into one banner that names them.
 */
export class BurstCoalescer {
  private recent: number[] = [];
  private held: NotificationDeliveryBatch[] = [];
  private heldSince = 0;
  private timer: TimerHandle | undefined;

  constructor(
    private readonly clock: Clock,
    private readonly deliver: (batch: NotificationDeliveryBatch) => void | Promise<void>
  ) {}

  submit(batch: NotificationDeliveryBatch): void {
    const now = this.clock.now();
    this.recent = this.recent.filter((at) => now - at < BURST_WINDOW_MS);
    if (this.held.length === 0 && this.recent.length < BURST_FREE_DELIVERIES) {
      this.recent.push(now);
      void this.deliver(batch);
      return;
    }
    if (this.held.length === 0) this.heldSince = now;
    this.held.push(batch);
    if (this.timer) this.clock.clearTimeout(this.timer);
    const wait = Math.min(BURST_HOLD_MS, Math.max(0, this.heldSince + BURST_MAX_HOLD_MS - now));
    this.timer = this.clock.setTimeout(() => this.release(), wait);
  }

  dispose(): void {
    if (this.timer) this.clock.clearTimeout(this.timer);
    this.timer = undefined;
    this.held = [];
  }

  private release(): void {
    const held = this.held;
    this.held = [];
    this.timer = undefined;
    this.recent.push(this.clock.now());
    if (held.length === 0) return;
    void this.deliver(held.length === 1 ? held[0]! : combine(held));
  }
}

/** One banner for several: it opens what the last of them opened, and names the rest. */
export function combine(batches: NotificationDeliveryBatch[]): NotificationDeliveryBatch {
  const last = batches[batches.length - 1]!;
  const allFinished = batches.every((batch) => batch.notification.kind === 'agent-complete');
  const names = [...new Set(batches.map((batch) => batch.notification.title))];
  const shown = names.slice(0, 3).join(' · ');
  const more = names.length > 3 ? ` and ${names.length - 3} more` : '';
  return {
    notification: last.notification,
    items: batches.flatMap((batch) => batch.items),
    summary: {
      title: allFinished
        ? `${batches.length} agents finished working`
        : `${batches.length} agents finished or need you`,
      body: `${shown}${more}`,
    },
  };
}
