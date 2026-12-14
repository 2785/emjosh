import type { SoundEvent } from '@core/primitives/agents/api';

/**
 * The shortest gap between two plays of the same sound. A dozen agents finishing together is one
 * moment to the user, not a dozen dings.
 */
export const MIN_SOUND_GAP_MS: Record<SoundEvent, number> = {
  task_complete: 6_000,
  needs_attention: 3_000,
};

/** Whether `event` may play now; records the play when it may. */
export function admitSound(event: SoundEvent, now: number, lastPlayed: Map<SoundEvent, number>) {
  const last = lastPlayed.get(event);
  if (last !== undefined && now - last < MIN_SOUND_GAP_MS[event]) return false;
  lastPlayed.set(event, now);
  return true;
}
