import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

/** Heredoc bodies and quoted strings: text a command carries, not commands it runs. */
const quoted = /<<-?\s*(['"]?)(\w+)\1[\s\S]*?\n\s*\2\b|'[^']*'|"(?:\\[\s\S]|[^"\\])*"/g;
/** A command that opens an MR: at the start of a line or of a step in a chain. */
const createCommand =
  /(?:^|[;&|(])\s*(?:env\s+(?:-u\s+\S+\s+)*|\w+=\S*\s+)*(?:(?:glab\s+mr|gh\s+pr)\s+create\b|git\s+push\b[^\n;&|]*merge_request\.create)/m;
/** The create commands print the new MR's URL on a line of its own. */
const pullRequestUrl = /^\s*(?:remote:\s*)?(https:\/\/\S+?\/(?:-\/merge_requests|pull)\/\d+)\s*$/gm;

/** The MRs opened by commands in a chat's history (the ACP runtime's history cache). */
export function createdPullRequestUrls(history: unknown): string[] {
  const found = new Set<string>();
  const visit = (value: unknown) => {
    if (Array.isArray(value)) return value.forEach(visit);
    if (!value || typeof value !== 'object') return;
    const item = value as Record<string, unknown>;
    if (item.kind === 'execute-tool-call') {
      const command = typeof item.command === 'string' ? item.command.replace(quoted, '""') : '';
      if (createCommand.test(command)) {
        for (const [, url] of String(item.outputText ?? '').matchAll(pullRequestUrl)) {
          found.add(url!);
        }
      }
      return;
    }
    Object.values(item).forEach(visit);
  };
  visit(history);
  return [...found];
}

const numberedUrl = /^(.*?)\/(?:-\/merge_requests|pull)\/(\d+)$/;

/**
 * Links each chat's workspace to the MRs its history shows it opening, and fetches the new ones.
 */
export async function recordCreatedPullRequests(
  chats: readonly { id: string; taskId: string | null }[],
  deps: {
    historyDir: string;
    link(taskId: string, urls: string[]): Promise<string[]>;
    fetch(pullRequest: { repositoryUrl: string; number: number }): Promise<unknown>;
  }
): Promise<void> {
  for (const chat of chats) {
    if (!chat.taskId) continue;
    let history: unknown;
    try {
      history = JSON.parse(await readFile(join(deps.historyDir, `${chat.id}.json`), 'utf8'));
    } catch {
      continue; // No history saved for this chat yet.
    }
    const urls = createdPullRequestUrls(history);
    if (urls.length === 0) continue;
    for (const url of await deps.link(chat.taskId, urls)) {
      const [, repositoryUrl, number] = numberedUrl.exec(url) ?? [];
      if (repositoryUrl) await deps.fetch({ repositoryUrl, number: Number(number) });
    }
  }
}
