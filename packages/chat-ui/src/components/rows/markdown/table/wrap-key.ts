/**
 * The view-state key that turns wrapping off for one table. Tables wrap by default (when they
 * are wider than their container), so the view state records the exception.
 */
export const tableNoWrapKey = (blockId: string) => `${blockId}:nowrap`;
