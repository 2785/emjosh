import { describe, expect, it, vi } from 'vitest';
import { importGlabAccounts } from './glab-account-import';

const STATUS = `gitlab.com
  ✓ Logged in to gitlab.com as shiqi2 (/home/me/.config/glab-cli/config.yml)
  ✓ Token found: **************************
`;

function setup(options: {
  status?: string;
  failStatus?: unknown;
  token?: string;
  connect?: () => Promise<{ success: true; accountId: string } | { success: false; error: string }>;
}) {
  const exec = vi.fn(async (_file: string, args: string[]) => {
    if (args[0] === 'auth') {
      if (options.failStatus) throw options.failStatus;
      return { stdout: '', stderr: options.status ?? STATUS };
    }
    return { stdout: `${options.token ?? 'glpat-abc'}\n`, stderr: '' };
  });
  const connect = vi.fn(
    options.connect ?? (async () => ({ success: true as const, accountId: 'gitlab.com:1' }))
  );
  return { exec, connect };
}

describe('importGlabAccounts', () => {
  it('connects each logged-in host with the token glab holds', async () => {
    const { exec, connect } = setup({});
    const result = await importGlabAccounts({ exec, connect });
    expect(result).toEqual({ success: true, importedAccountIds: ['gitlab.com:1'] });
    expect(exec).toHaveBeenCalledWith(
      'glab',
      ['config', 'get', 'token', '--host', 'gitlab.com'],
      expect.anything()
    );
    expect(connect).toHaveBeenCalledWith({
      instanceUrl: 'https://gitlab.com',
      apiToken: 'glpat-abc',
    });
  });

  it('reads the hosts from the output of a glab that exits non-zero', async () => {
    const { exec, connect } = setup({ failStatus: { code: 1, stdout: '', stderr: STATUS } });
    expect((await importGlabAccounts({ exec, connect })).success).toBe(true);
  });

  it('says so when glab is missing or not logged in', async () => {
    const missing = setup({ failStatus: { code: 'ENOENT' } });
    expect(await importGlabAccounts(missing)).toEqual({
      success: false,
      error: 'The glab CLI is not installed.',
    });
    const loggedOut = setup({ status: 'You are not logged in to any GitLab host.' });
    expect(await importGlabAccounts(loggedOut)).toEqual({
      success: false,
      error: 'No glab session found. Run glab auth login first.',
    });
  });

  it('skips a host whose token glab keeps in a keyring, and reports why when none imports', async () => {
    const { exec, connect } = setup({ token: '' });
    const result = await importGlabAccounts({ exec, connect });
    expect(result).toEqual({ success: false, error: "gitlab.com: glab doesn't expose its token" });
    expect(connect).not.toHaveBeenCalled();
  });

  it('reports a token GitLab rejects', async () => {
    const { exec, connect } = setup({
      connect: async () => ({ success: false, error: '401 Unauthorized' }),
    });
    expect(await importGlabAccounts({ exec, connect })).toEqual({
      success: false,
      error: 'gitlab.com: 401 Unauthorized',
    });
  });
});
