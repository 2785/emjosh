import { describe, expect, it } from 'vitest';
import type { SoundEvent } from '@core/primitives/agents/api';
import { admitSound, MIN_SOUND_GAP_MS } from './sound-rate-limit';

describe('admitSound', () => {
  it('plays one sound for a burst of the same kind, then again once it has passed', () => {
    const played = new Map<SoundEvent, number>();
    const burst = Array.from({ length: 36 }, (_, i) =>
      admitSound('task_complete', i * 400, played)
    );
    expect(burst.filter(Boolean)).toHaveLength(
      Math.ceil((36 * 400) / MIN_SOUND_GAP_MS.task_complete)
    );
    expect(burst[0]).toBe(true);
    expect(admitSound('task_complete', 60_000, played)).toBe(true);
  });

  it('keeps the two sounds apart', () => {
    const played = new Map<SoundEvent, number>();
    expect(admitSound('task_complete', 0, played)).toBe(true);
    expect(admitSound('needs_attention', 100, played)).toBe(true);
    expect(admitSound('needs_attention', 200, played)).toBe(false);
  });
});
