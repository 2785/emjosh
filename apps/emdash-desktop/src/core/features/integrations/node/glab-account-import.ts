type Exec = (
  file: string,
  args: string[],
  options: { timeout: number }
) => Promise<{ stdout: string; stderr: string }>;

export type ImportCliResult =
  | { success: true; importedAccountIds: string[] }
  | { success: false; error: string };

const GLAB_TIMEOUT_MS = 5_000;
/** `✓ Logged in to gitlab.com as someone (...)`, on stderr or stdout depending on the glab version. */
const LOGGED_IN = /Logged in to (\S+) as /g;

/**
 * Connects the GitLab hosts the `glab` CLI is logged in to, with the personal access tokens it
 * holds, so merge requests sync without making a second token. Hosts whose token glab keeps in a
 * keyring (not readable here) or that GitLab rejects are skipped.
 */
export async function importGlabAccounts(deps: {
  exec: Exec;
  connect(credentials: {
    instanceUrl: string;
    apiToken: string;
  }): Promise<{ success: true; accountId: string } | { success: false; error: string }>;
}): Promise<ImportCliResult> {
  let status: string;
  try {
    const { stdout, stderr } = await deps.exec('glab', ['auth', 'status'], {
      timeout: GLAB_TIMEOUT_MS,
    });
    status = `${stdout}\n${stderr}`;
  } catch (error) {
    // glab exits non-zero when any host is logged out but still lists the others.
    const output = error as { stdout?: unknown; stderr?: unknown; code?: unknown };
    if (output.code === 'ENOENT') {
      return { success: false, error: 'The glab CLI is not installed.' };
    }
    status = `${String(output.stdout ?? '')}\n${String(output.stderr ?? '')}`;
  }

  const hosts = [...new Set([...status.matchAll(LOGGED_IN)].map((match) => match[1]!))];
  if (hosts.length === 0) {
    return { success: false, error: 'No glab session found. Run glab auth login first.' };
  }

  const importedAccountIds: string[] = [];
  const failures: string[] = [];
  for (const host of hosts) {
    let token = '';
    try {
      token = (
        await deps.exec('glab', ['config', 'get', 'token', '--host', host], {
          timeout: GLAB_TIMEOUT_MS,
        })
      ).stdout.trim();
    } catch {
      token = '';
    }
    if (!token) {
      failures.push(`${host}: glab doesn't expose its token`);
      continue;
    }
    const connected = await deps.connect({ instanceUrl: `https://${host}`, apiToken: token });
    if (connected.success) importedAccountIds.push(connected.accountId);
    else failures.push(`${host}: ${connected.error}`);
  }

  if (importedAccountIds.length === 0) {
    return { success: false, error: failures.join('; ') || 'Nothing to import.' };
  }
  return { success: true, importedAccountIds };
}
