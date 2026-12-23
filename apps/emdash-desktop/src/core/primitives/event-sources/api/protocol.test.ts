import { describe, expect, it } from 'vitest';
import { CHANGE_KINDS, parseSourceLine } from './protocol';
import { SCRIPT_TYPES } from './script-types';

const event = {
  v: 1,
  type: 'pull_request',
  url: 'https://gitlab.com/acme/api/-/merge_requests/12',
  at: '2026-01-02T03:04:05Z',
  state: {
    status: 'open',
    draft: false,
    title: 'Add a thing',
    sourceBranch: 'feat/x',
    targetBranch: 'main',
    author: 'sam',
    checks: 'failing',
    review: null,
    conflicts: false,
  },
  change: { kind: 'pipeline_failed', actor: null, text: 'lint failed' },
};
const parse = (value: unknown) =>
  parseSourceLine(typeof value === 'string' ? value : JSON.stringify(value));
const reason = (value: unknown) => {
  const result = parse(value);
  return result.ok ? 'accepted' : result.reason;
};

describe('parseSourceLine', () => {
  it('accepts the three messages a source sends', () => {
    expect(parse(event).ok).toBe(true);
    expect(parse({ v: 1, type: 'hello', covers: ['https://gitlab.com/acme/'] }).ok).toBe(true);
    expect(parse({ v: 1, type: 'synced' }).ok).toBe(true);
  });

  it('says why it drops a line', () => {
    expect(reason('starting up')).toBe('not JSON');
    expect(reason({ ...event, url: 'https://gitlab.com/acme/api' })).toContain('url');
    expect(reason({ ...event, extra: 1 })).not.toBe('accepted');
    expect(reason({ ...event, state: { ...event.state, checks: 'green' } })).toContain(
      'state.checks'
    );
    expect(reason({ ...event, change: { kind: 'job_passed', actor: null, text: 'x' } })).toContain(
      'change.kind'
    );
    expect(reason({ ...event, v: 2 })).not.toBe('accepted');
  });
});

describe('SCRIPT_TYPES', () => {
  it('declares every change kind and state field', () => {
    for (const word of [...CHANGE_KINDS, ...Object.keys(event.state)]) {
      expect(SCRIPT_TYPES).toContain(word);
    }
  });
});
