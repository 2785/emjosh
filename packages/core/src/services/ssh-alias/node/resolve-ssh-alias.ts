import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

/** The `ssh -G <host>` output for a host. */
export type ReadSshConfig = (host: string) => Promise<string>;

const readWithSsh: ReadSshConfig = async (host) =>
  (await execFileAsync('ssh', ['-G', host], { timeout: 5_000 })).stdout;

const SSH_URL = /^(ssh:\/\/(?:[^@/]+@)?)([^/:]+)(.*)$/;
const SCP_URL = /^((?:[^@/:]+@)?)([^/:\\]+)(:(?!\/\/).*)$/;

const resolved = new Map<string, Promise<string | null>>();

async function realHost(alias: string, read: ReadSshConfig): Promise<string | null> {
  try {
    return /^hostname (\S+)$/m.exec(await read(alias))?.[1] ?? null;
  } catch {
    return null;
  }
}

/**
 * Replaces an SSH config alias in a remote URL with the host it stands for
 * (`git@github-personal:o/r` → `git@github.com:o/r`), so the remote is recognised as that forge.
 * Only names without a dot count as aliases: `Host github.com` with `HostName ssh.github.com`
 * keeps the name the forge is known by.
 */
export async function resolveSshAlias(
  url: string,
  read: ReadSshConfig = readWithSsh
): Promise<string> {
  const match = SSH_URL.exec(url) ?? SCP_URL.exec(url);
  if (!match) return url;
  const [, prefix, host, rest] = match;
  // A single letter is a Windows drive; a leading dash would be read as an ssh option.
  if (host!.includes('.') || host!.length === 1 || host!.startsWith('-')) return url;
  let pending = read === readWithSsh ? resolved.get(host!) : undefined;
  if (!pending) {
    pending = realHost(host!, read);
    if (read === readWithSsh) resolved.set(host!, pending);
  }
  const target = await pending;
  return target?.includes('.') ? `${prefix}${target}${rest}` : url;
}
