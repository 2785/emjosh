import { describe, expect, it } from 'vitest';
import {
  bypassDefault,
  choicesOf,
  matchCatalog,
  mergeCatalogs,
  validateAgentOptions,
} from './agent-options';

const catalog = [
  {
    id: 'model',
    name: 'Model',
    options: [
      { value: 'gemini-4-neon', name: 'Gemini 4 Neon' },
      { value: 'gemini-4-argon', name: 'Gemini 4 Argon' },
    ],
  },
  { id: 'mode', name: 'Mode', options: [{ value: 'auto' }, { value: 'bypass' }] },
];

describe('bypassDefault', () => {
  it('gives the bypass mode of the agents that have one', () => {
    expect(bypassDefault('claude', undefined)).toEqual({ mode: 'bypassPermissions' });
    expect(bypassDefault('antigravity', {})).toEqual({ mode: 'bypass' });
    expect(bypassDefault('codex', { model: 'x' })).toEqual({ mode: 'agent-full-access' });
  });

  it('leaves an explicit mode alone, and agents without a known bypass', () => {
    expect(bypassDefault('claude', { mode: 'plan' })).toEqual({});
    expect(bypassDefault('opencode', undefined)).toEqual({});
  });
});

describe('mergeCatalogs', () => {
  it('keeps every option once with the values of all catalogs', () => {
    const merged = mergeCatalogs([
      [{ id: 'model', options: [{ value: 'a' }] }],
      [
        { id: 'model', options: [{ value: 'a' }, { value: 'b' }] },
        { id: 'mode', options: [{ value: 'x' }] },
      ],
    ]);
    expect(merged.map((o) => [o.id, choicesOf(o).map((v) => v.value)])).toEqual([
      ['model', ['a', 'b']],
      ['mode', ['x']],
    ]);
  });
});

describe('validateAgentOptions', () => {
  it('accepts known options and values', () => {
    expect(validateAgentOptions(catalog, { model: 'gemini-4-neon', mode: 'bypass' })).toEqual([]);
  });

  it('names the valid choices for an unknown setting or value', () => {
    const problems = validateAgentOptions(catalog, { thinking: 'high', model: 'neon' });
    expect(problems[0]).toContain('no setting "thinking". It has: model, mode.');
    expect(problems[1]).toContain(
      '"neon" is not a value of model. Choose from: gemini-4-neon, gemini-4-argon.'
    );
  });

  it('has nothing to check against when the agent never reported a catalog', () => {
    expect(validateAgentOptions([], { anything: 'goes' })).toEqual([]);
  });
});

describe('matchCatalog', () => {
  it('finds a model by a part of its name', () => {
    expect(matchCatalog(catalog, 'neon')).toEqual([
      { id: 'model', name: 'Model', options: [{ value: 'gemini-4-neon', name: 'Gemini 4 Neon' }] },
    ]);
  });

  it('returns everything for an empty query, and a whole option when its id matches', () => {
    expect(matchCatalog(catalog, '')).toHaveLength(2);
    expect(matchCatalog([{ id: 'effort', name: 'Effort' }], 'eff')).toEqual([
      { id: 'effort', name: 'Effort' },
    ]);
  });
});

describe('grouped choices', () => {
  const grouped = [
    {
      id: 'model',
      options: [
        { group: 'Gemini', name: 'Gemini', options: [{ value: 'gemini-4-neon', name: 'Neon' }] },
        { value: 'claude-opus-5-5', name: 'Opus 5.5' },
      ],
    },
  ];

  it('treats choices under a heading like the others', () => {
    expect(validateAgentOptions(grouped, { model: 'gemini-4-neon' })).toEqual([]);
    expect(validateAgentOptions(grouped, { model: 'claude-opus-5-5' })).toEqual([]);
    expect(validateAgentOptions(grouped, { model: 'nope' })[0]).toContain(
      'Choose from: gemini-4-neon, claude-opus-5-5.'
    );
    expect(mergeCatalogs([grouped])[0]!.options).toEqual([
      { value: 'gemini-4-neon', name: 'Neon' },
      { value: 'claude-opus-5-5', name: 'Opus 5.5' },
    ]);
  });
});
