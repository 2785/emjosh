import { describe, expect, it, vi } from 'vitest';
import { shareByHost } from './host-subscriptions';

function setup() {
  const opened: {
    projectId: string;
    push: (value: string) => void;
    fail: () => void;
    close: () => void;
  }[] = [];
  const share = shareByHost<string>((_host, projectId, push, fail) => {
    const close = vi.fn();
    opened.push({ projectId, push, fail, close });
    return close;
  });
  const watch = (
    projectId: string,
    listener: (value: string) => void = vi.fn(),
    computer: string | null = null
  ) => share({ computer, host: 'local:local', projectId }, listener);
  return { watch, opened };
}

describe('shareByHost', () => {
  it('subscribes once per host and hands late watchers the last value', () => {
    const { watch, opened } = setup();
    const first = vi.fn();
    const second = vi.fn();
    watch('p1', first);
    opened[0]!.push('v1');
    watch('p2', second);
    opened[0]!.push('v2');

    expect(opened).toHaveLength(1);
    expect(first.mock.calls).toEqual([['v1'], ['v2']]);
    expect(second.mock.calls).toEqual([['v1'], ['v2']]);
  });

  it('closes with the last watcher, and moves off a project nobody watches any more', () => {
    const { watch, opened } = setup();
    const stopFirst = watch('p1');
    const stopSecond = watch('p2');

    stopFirst();
    expect(opened[0]!.close).toHaveBeenCalled();
    expect(opened[1]!.projectId).toBe('p2');

    stopSecond();
    expect(opened[1]!.close).toHaveBeenCalled();
    watch('p3');
    expect(opened).toHaveLength(3);
  });

  it('keeps a paired computer’s list apart from this computer’s, though both call it local', () => {
    const { watch, opened } = setup();
    const mine = vi.fn();
    const theirs = vi.fn();
    watch('p1', mine);
    watch('p2', theirs, 'peer-studio');
    opened[0]!.push('mine');
    opened[1]!.push('theirs');

    expect(mine.mock.calls).toEqual([['mine']]);
    expect(theirs.mock.calls).toEqual([['theirs']]);
  });

  it('subscribes again for the next watcher after a failure', () => {
    const { watch, opened } = setup();
    watch('p1');
    opened[0]!.fail();
    watch('p2');

    expect(opened[0]!.close).toHaveBeenCalled();
    expect(opened[1]!.projectId).toBe('p2');
  });
});
