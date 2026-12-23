import type { EventSourceConfig } from '@core/features/event-sources/contributions/settings';
import type { EventSourceStatus, SourceMessage } from '@core/primitives/event-sources/api/protocol';
import { EventRouter, type EventRouterDeps } from './event-router';
import { SourceProcess, type SourceProcessDeps } from './source-process';

export type EventSourcesDeps = EventRouterDeps & {
  configured(): Promise<EventSourceConfig[]>;
  /** Every request an open workspace has or watches, for sources to report on. */
  watchedUrls(): Promise<string[]>;
  setCoverage(prefixes: string[]): Promise<unknown>;
  env: SourceProcessDeps['env'];
  nodePath: string;
  log: SourceProcessDeps['log'];
};

const RECONCILE_MS = 3_000;
const WATCH_REFRESH_MS = 30_000;

type Running = { process: SourceProcess; covers: string[] };

/** Runs the event sources in settings and keeps them told what to report on. */
export class EventSourcesService {
  private readonly running = new Map<string, Running>();
  private readonly router: EventRouter;
  private readonly timer: ReturnType<typeof setInterval>;
  private urls: string[] = [];
  private urlsAt = 0;
  private coverage = '[]';
  private busy = false;

  constructor(private readonly deps: EventSourcesDeps) {
    this.router = new EventRouter(deps);
    this.timer = setInterval(() => void this.reconcile(), RECONCILE_MS);
    this.timer.unref?.();
    void this.reconcile();
  }

  statuses(): EventSourceStatus[] {
    return [...this.running.values()].map(({ process }) => process.status);
  }

  /** Whether anything is reporting events right now. */
  delivering(): boolean {
    return this.statuses().some((status) => status.running);
  }

  /** Re-reads what's watched at the next pass, e.g. after a workspace gains a watch. */
  watchesChanged(): void {
    this.urlsAt = 0;
  }

  async reconcile(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      const wanted = new Map(
        (await this.deps.configured())
          .filter((source) => source.enabled)
          .map((source) => [`${source.name}\n${source.command}`, source])
      );
      for (const [key, { process }] of this.running) {
        if (wanted.has(key)) continue;
        process.stop();
        this.running.delete(key);
      }
      for (const [key, source] of wanted) {
        if (!this.running.has(key)) this.running.set(key, this.start(source));
      }
      if (this.running.size > 0 && Date.now() - this.urlsAt > WATCH_REFRESH_MS) {
        this.urlsAt = Date.now();
        // Said again now and then: the pull request worker forgets it if it restarts.
        this.coverage = '';
        this.urls = await this.deps.watchedUrls();
      }
      for (const { process } of this.running.values()) process.watch(this.urls);
      await this.publishCoverage();
    } catch (error) {
      this.deps.log.warn('Reconciling event sources failed', { error: String(error) });
    } finally {
      this.busy = false;
    }
  }

  dispose(): void {
    clearInterval(this.timer);
    for (const { process } of this.running.values()) process.stop();
    this.running.clear();
    this.router.dispose();
  }

  private start(source: EventSourceConfig): Running {
    const running: Running = { covers: [], process: null as unknown as SourceProcess };
    running.process = new SourceProcess(source.name, source.command, {
      env: this.deps.env,
      nodePath: this.deps.nodePath,
      log: this.deps.log,
      onMessage: (message) => this.receive(source.name, running, message),
      onStop: () => {
        running.covers = [];
        void this.publishCoverage();
      },
    });
    return running;
  }

  private receive(name: string, running: Running, message: SourceMessage): void {
    if (message.type === 'hello') {
      running.covers = message.covers;
      void this.publishCoverage();
    } else if (message.type === 'pull_request') {
      void this.router.handle(name, message);
    }
  }

  /** Polling stops only for what a live source says it covers. */
  private async publishCoverage(): Promise<void> {
    const prefixes = [...this.running.values()].flatMap((entry) => entry.covers).sort();
    const next = JSON.stringify(prefixes);
    if (next === this.coverage) return;
    this.coverage = next;
    await this.deps.setCoverage(prefixes).catch(() => {
      this.coverage = '';
    });
  }
}
