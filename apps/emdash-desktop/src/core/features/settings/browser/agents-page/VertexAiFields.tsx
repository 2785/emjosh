import { Field, Input, Label, Switch } from '@emdash/ui/react/primitives';
import React, { useId } from 'react';
import {
  DEFAULT_VERTEX_REGION,
  readClaudeVertex,
  withClaudeVertex,
} from '@core/primitives/agent-accounts/api/agent-accounts';

/**
 * Claude on Google Vertex AI as an explicit choice, so usage bills to a GCP project the user named
 * rather than one that happens to be set in the shell. Turning it on writes the three variables
 * Claude Code reads into `env`; credentials come from the machine's gcloud login.
 */
export function VertexAiFields({
  env,
  onChange,
}: {
  env: Record<string, string>;
  onChange: (env: Record<string, string>) => void;
}) {
  const id = useId();
  const vertex = readClaudeVertex(env);

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <Switch
          id={`${id}-vertex`}
          checked={vertex !== null}
          onCheckedChange={(on) =>
            onChange(
              withClaudeVertex(env, on ? { projectId: '', region: DEFAULT_VERTEX_REGION } : null)
            )
          }
        />
        <Label htmlFor={`${id}-vertex`}>Use Vertex AI</Label>
      </div>
      {vertex && (
        <div className="grid grid-cols-2 gap-2">
          <Field.Root>
            <Label htmlFor={`${id}-project`}>GCP project</Label>
            <Input
              id={`${id}-project`}
              value={vertex.projectId}
              placeholder="my-gcp-project"
              className="font-mono text-sm"
              onChange={(event) =>
                onChange(withClaudeVertex(env, { ...vertex, projectId: event.target.value }))
              }
            />
          </Field.Root>
          <Field.Root>
            <Label htmlFor={`${id}-region`}>Region</Label>
            <Input
              id={`${id}-region`}
              value={vertex.region}
              placeholder={DEFAULT_VERTEX_REGION}
              className="font-mono text-sm"
              onChange={(event) =>
                onChange(withClaudeVertex(env, { ...vertex, region: event.target.value }))
              }
            />
          </Field.Root>
          {vertex.projectId.trim() === '' && (
            <p className="col-span-2 text-xs text-foreground-muted">
              Enter the GCP project to bill. Claude signs in with this machine's gcloud login.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
