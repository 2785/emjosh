import { Button, Field, Input, Label, Switch } from '@emdash/ui/react/primitives';
import { observer } from 'mobx-react-lite';
import { useEffect, useState } from 'react';
import type { EventSourceConfig } from '@core/features/event-sources/contributions/settings';
import { useAppSettingsKey } from '@core/features/settings/api/browser/use-app-settings-key';
import { getWorkspaceControlClient } from '@core/features/workspace-control/api/browser/client';
import type { EventSourceStatus } from '@core/primitives/event-sources/api/protocol';

const STATUS_POLL_MS = 3_000;

function useStatuses(): EventSourceStatus[] {
  const [statuses, setStatuses] = useState<EventSourceStatus[]>([]);
  useEffect(() => {
    let live = true;
    const read = () =>
      void getWorkspaceControlClient()
        .then((client) => client.eventSourceStatuses())
        .then((next) => live && setStatuses(next))
        .catch(() => {});
    read();
    const timer = setInterval(read, STATUS_POLL_MS);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, []);
  return statuses;
}

function describe(status: EventSourceStatus | undefined): string {
  if (!status) return 'Starting';
  const parts = [status.running ? 'Running' : `Stopped: ${status.lastError ?? 'not started'}`];
  if (status.lastEventAt) {
    parts.push(`last message ${new Date(status.lastEventAt).toLocaleTimeString()}`);
  }
  if (status.lastRejected) {
    parts.push(`${status.rejected} dropped, latest: ${status.lastRejected.reason}`);
  }
  return parts.join(' · ');
}

/** Scripts that report merge request events, so Emjosh needn't poll for them. */
export const EventSourcesCard = observer(function EventSourcesCard() {
  const { value, update, isLoading } = useAppSettingsKey('eventSources');
  const sources = value?.sources ?? [];
  const statuses = useStatuses();
  const [name, setName] = useState('');
  const [command, setCommand] = useState('');
  const taken = sources.some((source) => source.name === name.trim());

  const add = () => {
    if (!name.trim() || !command.trim() || taken) return;
    update({
      sources: [...sources, { name: name.trim(), command: command.trim(), enabled: true }],
    });
    setName('');
    setCommand('');
  };
  const change = (target: EventSourceConfig, next: EventSourceConfig | null) =>
    update({
      sources: sources.flatMap((source) => (source !== target ? [source] : next ? [next] : [])),
    });

  return (
    <Field.Root>
      <Label>Event sources</Label>
      <p className="text-xs text-foreground-muted">
        Scripts that report what happens to merge and pull requests, one JSON object per line. A .ts
        or .js file runs with Emjosh’s own Node; anything else runs in your shell. Workspaces
        receive the events they watch.
      </p>
      <div className="mt-2 space-y-2">
        {sources.map((source) => (
          <div key={source.name} className="flex items-center gap-2">
            <Switch
              checked={source.enabled}
              onCheckedChange={(enabled) => change(source, { ...source, enabled })}
            />
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm">{source.name}</div>
              <div className="truncate text-xs text-foreground-muted">{source.command}</div>
              {source.enabled && (
                <div className="truncate text-xs text-foreground-muted">
                  {describe(statuses.find((status) => status.name === source.name))}
                </div>
              )}
            </div>
            <Button variant="secondary" onClick={() => change(source, null)}>
              Remove
            </Button>
          </div>
        ))}
        <div className="flex gap-2">
          <Input
            value={name}
            disabled={isLoading}
            placeholder="Name"
            onChange={(event) => setName(event.target.value)}
          />
          <Input
            value={command}
            disabled={isLoading}
            placeholder="~/.config/emjosh/events.ts"
            onChange={(event) => setCommand(event.target.value)}
            onKeyDown={(event) => event.key === 'Enter' && add()}
          />
          <Button
            variant="secondary"
            disabled={isLoading || !name.trim() || !command.trim() || taken}
            onClick={add}
          >
            Add source
          </Button>
        </div>
      </div>
    </Field.Root>
  );
});
