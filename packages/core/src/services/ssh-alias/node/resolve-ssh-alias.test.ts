import { describe, expect, it } from 'vitest';
import { resolveSshAlias } from './resolve-ssh-alias';

const read = async (host: string) =>
  `user git\nhostname ${host === 'github-personal' ? 'github.com' : host}\nport 22\n`;

describe('resolveSshAlias', () => {
  it('replaces an alias with its host', async () => {
    await expect(resolveSshAlias('git@github-personal:o/r.git', read)).resolves.toBe(
      'git@github.com:o/r.git'
    );
    await expect(resolveSshAlias('ssh://git@github-personal/o/r.git', read)).resolves.toBe(
      'ssh://git@github.com/o/r.git'
    );
  });

  it('leaves real hosts, unknown names and non-SSH remotes alone', async () => {
    for (const url of [
      'git@github.com:o/r.git',
      'git@buildbox:o/r.git',
      'https://github-personal/o/r.git',
      'file:///tmp/r.git',
      '/tmp/r.git',
      'C:\\repos\\r',
    ]) {
      await expect(resolveSshAlias(url, read)).resolves.toBe(url);
    }
  });
});
