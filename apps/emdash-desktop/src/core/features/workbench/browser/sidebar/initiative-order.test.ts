import { describe, expect, it } from 'vitest';
import { INITIATIVE_SWAP_THRESHOLD_MS as HOUR, stableOrderByActivity } from './initiative-order';

const activity = (entries: Record<string, number>) => new Map(Object.entries(entries));

describe('stableOrderByActivity', () => {
  it('orders newest first when there is no previous order', () => {
    expect(stableOrderByActivity([], activity({ a: 0, b: 3 * HOUR, c: 2 * HOUR }))).toEqual([
      'b',
      'c',
      'a',
    ]);
  });

  it('keeps the shown order while activity differs by less than the threshold', () => {
    expect(stableOrderByActivity(['a', 'b'], activity({ a: 0, b: HOUR - 1 }))).toEqual(['a', 'b']);
    expect(stableOrderByActivity(['a', 'b'], activity({ a: 0, b: HOUR }))).toEqual(['a', 'b']);
  });

  it('swaps once an initiative is newer by more than the threshold', () => {
    expect(stableOrderByActivity(['a', 'b'], activity({ a: 0, b: HOUR + 1 }))).toEqual(['b', 'a']);
  });

  it('lets a very active initiative rise past several neighbours', () => {
    const order = stableOrderByActivity(
      ['a', 'b', 'c'],
      activity({ a: 5 * HOUR, b: 4 * HOUR, c: 10 * HOUR })
    );
    expect(order).toEqual(['c', 'a', 'b']);
  });

  it('puts a new initiative where its activity belongs, and drops the ones that are gone', () => {
    expect(
      stableOrderByActivity(
        ['a', 'b', 'gone'],
        activity({ a: 10 * HOUR, b: 5 * HOUR, n: 7 * HOUR })
      )
    ).toEqual(['a', 'n', 'b']);
    // A new one only slightly newer than the last stays last.
    expect(stableOrderByActivity(['a', 'b'], activity({ a: 10 * HOUR, b: 0, n: 1_000 }))).toEqual([
      'a',
      'b',
      'n',
    ]);
  });

  it('does not move anything when nothing changes between calls', () => {
    const first = stableOrderByActivity([], activity({ a: 0, b: 30 * 60_000, c: 2 * HOUR }));
    const second = stableOrderByActivity(first, activity({ a: 0, b: 30 * 60_000, c: 2 * HOUR }));
    expect(second).toEqual(first);
  });
});
