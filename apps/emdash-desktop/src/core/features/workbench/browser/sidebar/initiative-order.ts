/** Initiatives swap places only when their latest activity differs by more than this. */
export const INITIATIVE_SWAP_THRESHOLD_MS = 60 * 60 * 1000;

/**
 * The initiatives ordered by latest activity, newest first, without the list jittering: starting
 * from the order shown last time, an initiative moves up past its neighbour only when its latest
 * activity is more than `thresholdMs` newer. Initiatives never shown before start at the end and
 * rise to where their activity puts them; with no previous order the list is simply newest first.
 *
 * @example
 * // B is 10 minutes newer than A: A stays first.
 * stableOrderByActivity(['a', 'b'], new Map([['a', 0], ['b', 600_000]]), 3_600_000) // ['a', 'b']
 */
export function stableOrderByActivity(
  previous: readonly string[],
  activity: ReadonlyMap<string, number>,
  thresholdMs: number = INITIATIVE_SWAP_THRESHOLD_MS
): string[] {
  const shown = previous.filter((id) => activity.has(id));
  const fresh = [...activity.keys()].filter((id) => !shown.includes(id));
  const order =
    shown.length === 0
      ? [...fresh].sort((a, b) => activity.get(b)! - activity.get(a)!)
      : [...shown, ...fresh];

  // Each swap removes one pair that is out of order by more than the threshold, so this ends.
  for (let swapped = true; swapped; ) {
    swapped = false;
    for (let i = 1; i < order.length; i += 1) {
      if (activity.get(order[i]!)! - activity.get(order[i - 1]!)! > thresholdMs) {
        [order[i - 1], order[i]] = [order[i]!, order[i - 1]!];
        swapped = true;
      }
    }
  }
  return order;
}
