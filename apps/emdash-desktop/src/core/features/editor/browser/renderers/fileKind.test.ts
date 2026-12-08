import { describe, expect, it } from 'vitest';
import {
  getFileKind,
  isBinaryForDiff,
  isMonacoBackedKind,
} from '@core/features/editor/api/browser/renderers/fileKind';

describe('fileKind', () => {
  it('treats csv as a Monaco-backed preview kind', () => {
    const kind = getFileKind('customers.csv');

    expect(kind).toBe('csv');
    expect(isMonacoBackedKind(kind)).toBe(true);
  });
});

describe('pdf files', () => {
  it('have their own kind and count as binary for diffs', () => {
    expect(getFileKind('/a/report.PDF')).toBe('pdf');
    expect(isBinaryForDiff('/a/report.pdf')).toBe(true);
  });
});
