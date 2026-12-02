import { readFile } from 'node:fs/promises';
import { endOfMessage } from './workspace-digest';

type SavedHistory = {
  turns?: { items?: { kind?: string; role?: string; text?: string }[] }[];
};

/**
 * The end of the latest assistant message in a saved chat history (`acp-history/<id>.json`), or
 * undefined when the file is missing, unreadable or holds no assistant message.
 */
export async function lastAssistantMessage(historyFile: string): Promise<string | undefined> {
  let history: SavedHistory;
  try {
    history = JSON.parse(await readFile(historyFile, 'utf8')) as SavedHistory;
  } catch {
    return undefined;
  }
  for (const turn of [...(history.turns ?? [])].reverse()) {
    for (const item of [...(turn.items ?? [])].reverse()) {
      if (item.kind === 'message' && item.role === 'assistant' && item.text?.trim()) {
        return endOfMessage(item.text);
      }
    }
  }
  return undefined;
}
