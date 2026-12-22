import { describe, expect, it, vi } from 'vitest';
import { shareByHost } from './host-subscriptions';

function setup() {
  const opened: { projectId: string; push: (value: string) => void; close: () => void }[] = [];
  const watch = shareByHost<string>((_host, projectId, push) => {
    const close = vi.fn();
    opened.push({ projectId, push, close });
    return close;
  });
  return { watch, opened };
}

describe('shareByHost', () => {
  it('subscribes once per host and hands late watchers the last value', () => {
    const { watch, opened } = setup();
    const first = vi.fn();
    const second = vi.fn();
    watch('h', 'p1', first);
    opened[0]!.push('v1');
    watch('h', 'p2', second);
    opened[0]!.push('v2');

    expect(opened).toHaveLength(1);
    expect(first.mock.calls).toEqual([['v1'], ['v2']]);
    expect(second.mock.calls).toEqual([['v1'], ['v2']]);
  });

  it('closes with the last watcher, and moves off a project nobody watches any more', () => {
    const { watch, opened } = setup();
    const stopFirst = watch('h', 'p1', vi.fn());
    const stopSecond = watch('h', 'p2', vi.fn());

    stopFirst();
    expect(opened[0]!.close).toHaveBeenCalled();
    expect(opened[1]!.projectId).toBe('p2');

    stopSecond();
    expect(opened[1]!.close).toHaveBeenCalled();
    watch('h', 'p3', vi.fn());
    expect(opened).toHaveLength(3);
  });
});
