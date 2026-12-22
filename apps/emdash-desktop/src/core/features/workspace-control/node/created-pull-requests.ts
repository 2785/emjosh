import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

/** Commands whose output names the MR they opened. */
const createCommand = /\b(glab\s+mr\s+create|gh\s+pr\s+create|merge_request\.create)\b/;
const pullRequestUrl = /https:\/\/[^\s"'<>)\]]+?\/(?:-\/merge_requests|pull)\/\d+(?![\w/])/g;

/** The MRs opened by commands in a chat's history (the ACP runtime's history cache). */
export function createdPullRequestUrls(history: unknown): string[] {
  const found = new Set<string>();
  const visit = (value: unknown) => {
    if (Array.isArray(value)) return value.forEach(visit);
    if (!value || typeof value !== 'object') return;
    const item = value as Record<string, unknown>;
    if (item.kind === 'execute-tool-call') {
      if (typeof item.command === 'string' && createCommand.test(item.command)) {
        for (const url of String(item.outputText ?? '').match(pullRequestUrl) ?? []) {
          found.add(url);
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
