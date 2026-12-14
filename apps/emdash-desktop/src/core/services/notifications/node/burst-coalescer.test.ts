import { describe, expect, it } from 'vitest';
import type { Clock, NotificationDeliveryBatch, TimerHandle } from '../api/ports';
import type { AppNotification } from '../api/schemas';
import { BURST_FREE_DELIVERIES, BURST_HOLD_MS, BurstCoalescer } from './burst-coalescer';

class FakeClock implements Clock {
  time = 0;
  private timers = new Map<number, { at: number; run: () => void }>();
  private next = 1;
  now() {
    return this.time;
  }
  setTimeout(run: () => void, ms: number): TimerHandle {
    const id = this.next++;
    this.timers.set(id, { at: this.time + ms, run });
    return id as unknown as TimerHandle;
  }
  clearTimeout(timer: TimerHandle) {
    this.timers.delete(timer as unknown as number);
  }
  advance(ms: number) {
    const end = this.time + ms;
    for (;;) {
      const due = [...this.timers].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at);
      const first = due[0];
      if (!first) break;
      this.timers.delete(first[0]);
      this.time = first[1].at;
      first[1].run();
    }
    this.time = end;
  }
}

const batch = (title: string, kind = 'agent-complete'): NotificationDeliveryBatch => {
  const notification = { id: title, kind, title, body: 'done', count: 1 } as AppNotification;
  return { notification, items: [notification], summary: { title, body: 'done' } };
};

describe('BurstCoalescer', () => {
  it('shows the first banners as they come, then merges the rest into one', () => {
    const clock = new FakeClock();
    const shown: NotificationDeliveryBatch[] = [];
    const bursts = new BurstCoalescer(clock, (b) => void shown.push(b));
    for (let i = 0; i < 12; i++) {
      bursts.submit(batch(`Claude Code - Workspace ${i}`));
      clock.advance(300);
    }
    expect(shown).toHaveLength(BURST_FREE_DELIVERIES);
    clock.advance(BURST_HOLD_MS);
    expect(shown).toHaveLength(BURST_FREE_DELIVERIES + 1);
    expect(shown.at(-1)!.summary).toEqual({
      title: '9 agents finished working',
      body: 'Claude Code - Workspace 3 · Claude Code - Workspace 4 · Claude Code - Workspace 5 and 6 more',
    });
  });

  it('shows a lone banner after a burst as itself, and an ordinary pace untouched', () => {
    const clock = new FakeClock();
    const shown: NotificationDeliveryBatch[] = [];
    const bursts = new BurstCoalescer(clock, (b) => void shown.push(b));
    for (let i = 0; i < 6; i++) {
      bursts.submit(batch(`w${i}`));
      clock.advance(20_000);
    }
    expect(shown.map((b) => b.summary.title)).toEqual(['w0', 'w1', 'w2', 'w3', 'w4', 'w5']);
  });

  it('releases a held banner on its own, and says "or need you" when kinds differ', () => {
    const clock = new FakeClock();
    const shown: NotificationDeliveryBatch[] = [];
    const bursts = new BurstCoalescer(clock, (b) => void shown.push(b));
    for (let i = 0; i < 3; i++) bursts.submit(batch(`w${i}`));
    bursts.submit(batch('late'));
    expect(shown).toHaveLength(3);
    clock.advance(BURST_HOLD_MS);
    expect(shown.at(-1)!.summary.title).toBe('late');
    for (let i = 0; i < 2; i++)
      bursts.submit(batch(`x${i}`, i === 0 ? 'agent-attention' : undefined));
    clock.advance(BURST_HOLD_MS);
    expect(shown.at(-1)!.summary.title).toBe('2 agents finished or need you');
  });
});
