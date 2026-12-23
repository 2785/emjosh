import { spawn, type ChildProcess } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import {
  parseSourceLine,
  PROTOCOL_VERSION,
  type EventSourceStatus,
  type SourceMessage,
} from '@core/primitives/event-sources/api/protocol';
import { SCRIPT_TYPES, SCRIPT_TYPES_FILE } from '@core/primitives/event-sources/api/script-types';

const MIN_BACKOFF_MS = 1_000;
const MAX_BACKOFF_MS = 60_000;
/** A run this long counts as healthy, so the next restart is quick again. */
const HEALTHY_MS = 60_000;
const MAX_LINE = 64 * 1024;

export type SourceProcessDeps = {
  env(): Promise<NodeJS.ProcessEnv>;
  /** The Node binary that runs script files; Electron's own, in the app. */
  nodePath: string;
  onMessage(message: SourceMessage): void;
  /** The script stopped; what it covered needs polling again. */
  onStop(): void;
  log: { warn(message: string, meta?: object): void; info(message: string, meta?: object): void };
};

/** A script path on its own, which Emjosh runs with its built-in Node. */
export function scriptPath(command: string): string | null {
  const trimmed = command.trim();
  if (!/^(~\/|\/|[A-Za-z]:\\)[^"'|;&<>$]*\.(ts|mts|js|mjs)$/.test(trimmed)) return null;
  return trimmed.startsWith('~/') ? join(homedir(), trimmed.slice(2)) : trimmed;
}

/** Keeps one event source running, restarting it with backoff. */
export class SourceProcess {
  readonly status: EventSourceStatus;
  private child: ChildProcess | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private backoff = MIN_BACKOFF_MS;
  private watched: string[] = [];
  private stopped = false;

  constructor(
    name: string,
    readonly command: string,
    private readonly deps: SourceProcessDeps
  ) {
    this.status = {
      name,
      running: false,
      lastEventAt: null,
      lastRejected: null,
      rejected: 0,
      lastError: null,
    };
    void this.start();
  }

  /** Asks the script for the current state of these, now and after each restart. */
  watch(urls: readonly string[]): void {
    const added = urls.filter((url) => !this.watched.includes(url));
    this.watched = [...urls];
    this.send(added);
  }

  stop(): void {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    this.kill();
  }

  private send(urls: string[]): void {
    if (urls.length === 0 || !this.child?.stdin?.writable) return;
    this.child.stdin.write(`${JSON.stringify({ v: PROTOCOL_VERSION, type: 'watch', urls })}\n`);
  }

  private async start(): Promise<void> {
    const startedAt = Date.now();
    try {
      const env = await this.deps.env();
      if (this.stopped) return;
      const script = scriptPath(this.command);
      // Its own process group, so stopping it also stops what it started.
      const options = { detached: process.platform !== 'win32', windowsHide: true };
      if (script) {
        await writeFile(join(dirname(script), SCRIPT_TYPES_FILE), SCRIPT_TYPES);
        this.child = spawn(this.deps.nodePath, [script], {
          ...options,
          env: { ...env, ELECTRON_RUN_AS_NODE: '1' },
        });
      } else {
        this.child = spawn(this.command, { ...options, env, shell: true });
      }
    } catch (error) {
      this.ended(startedAt, String(error));
      return;
    }
    const child = this.child;
    this.status.running = true;
    let lastStderr: string | null = null;
    child.stdin?.on('error', () => {});
    createInterface({ input: child.stdout! }).on('line', (line) => this.receive(line));
    createInterface({ input: child.stderr! }).on('line', (line) => {
      lastStderr = line.slice(0, 500);
      this.deps.log.info(`Event source ${this.status.name}: ${lastStderr}`);
    });
    let ended = false;
    const end = (reason: string) => {
      if (ended) return;
      ended = true;
      this.kill();
      this.ended(startedAt, lastStderr ? `${reason}: ${lastStderr}` : reason);
    };
    child.on('error', (error) => end(String(error)));
    child.on('exit', (code, signal) => end(`exited with ${signal ?? code}`));
    this.send(this.watched);
  }

  private receive(line: string): void {
    if (!line.trim()) return;
    const parsed =
      line.length > MAX_LINE
        ? ({ ok: false, reason: 'line too long' } as const)
        : parseSourceLine(line);
    if (!parsed.ok) {
      this.status.rejected++;
      this.status.lastRejected = {
        line: line.slice(0, 300),
        reason: parsed.reason,
        at: Date.now(),
      };
      this.deps.log.warn(`Event source ${this.status.name}: dropped a line (${parsed.reason})`);
      return;
    }
    this.status.lastEventAt = Date.now();
    this.deps.onMessage(parsed.message);
  }

  /** Signals only the group this process was spawned as. */
  private kill(): void {
    const child = this.child;
    this.child = null;
    if (!child?.pid) return;
    try {
      if (process.platform === 'win32') spawn('taskkill', ['/pid', `${child.pid}`, '/T', '/F']);
      else process.kill(-child.pid, 'SIGTERM');
    } catch {
      // Already gone.
    }
  }

  private ended(startedAt: number, reason: string): void {
    this.status.running = false;
    this.deps.onStop();
    if (this.stopped) return;
    this.status.lastError = reason;
    this.deps.log.warn(`Event source ${this.status.name} stopped`, { reason });
    this.backoff =
      Date.now() - startedAt > HEALTHY_MS
        ? MIN_BACKOFF_MS
        : Math.min(this.backoff * 2, MAX_BACKOFF_MS);
    this.timer = setTimeout(() => void this.start(), this.backoff);
  }
}
