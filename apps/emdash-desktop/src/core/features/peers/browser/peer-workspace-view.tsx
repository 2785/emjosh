import { Spinner } from '@emdash/ui/react/primitives';
import { useEffect, useState, type ReactNode } from 'react';
import { Titlebar } from '@core/features/workbench/contributions/browser/Titlebar';
import { useWorkspaceViewParams } from '@core/primitives/navigation/browser/navigation-hooks';
import { defineViewRuntime } from '@core/primitives/views/react';
import type { PeerEmbed } from '../api';
import { getPeersClient } from '../api/browser/client';
import { peerWorkspaceViewDef } from '../contributions/views';

type Params = { computerId: string; workspaceId?: string };

function useEmbed({ computerId, workspaceId }: Params) {
  const [state, setState] = useState<
    { kind: 'loading' } | { kind: 'ready'; embed: PeerEmbed } | { kind: 'error'; message: string }
  >({ kind: 'loading' });
  useEffect(() => {
    let cancelled = false;
    setState({ kind: 'loading' });
    void getPeersClient()
      .then((client) => client.embed({ id: computerId, workspaceId }))
      .then((embed) => !cancelled && setState({ kind: 'ready', embed }))
      .catch(
        (error: unknown) =>
          !cancelled &&
          setState({
            kind: 'error',
            message: error instanceof Error ? error.message : String(error),
          })
      );
    return () => {
      cancelled = true;
    };
  }, [computerId, workspaceId]);
  return state;
}

function Banner({ embed }: { embed: PeerEmbed }) {
  return (
    <span className="flex items-center gap-2 text-sm">
      <span
        className="rounded px-1.5 py-0.5 text-xs font-semibold text-white"
        style={{ background: embed.computer.color }}
      >
        {embed.computer.name}
      </span>
      <span className="truncate text-foreground-muted">
        {embed.workspaceName ?? 'Other computer'}
      </span>
    </span>
  );
}

function PeerWorkspaceTitlebar() {
  const { params } = useWorkspaceViewParams();
  const state = useEmbed(params as Params);
  return <Titlebar leftSlot={state.kind === 'ready' ? <Banner embed={state.embed} /> : <span />} />;
}

function PeerWorkspaceMain() {
  const { params } = useWorkspaceViewParams();
  const state = useEmbed(params as Params);
  if (state.kind === 'loading') {
    return (
      <div className="flex h-full items-center justify-center">
        <Spinner size="sm" />
      </div>
    );
  }
  if (state.kind === 'error') {
    return (
      <div className="flex h-full items-center justify-center p-6 text-sm text-foreground-passive">
        {state.message}
      </div>
    );
  }
  const { embed } = state;
  return (
    <div className="h-full w-full" style={{ boxShadow: `inset 0 0 0 2px ${embed.computer.color}` }}>
      <webview
        key={embed.url}
        src={embed.url}
        partition={embed.partition}
        style={{ display: 'flex', width: '100%', height: '100%' }}
      />
    </div>
  );
}

function PeerWorkspaceWrap({ children }: { children: ReactNode }) {
  return <>{children}</>;
}

export const peerWorkspaceViewRuntime = defineViewRuntime(peerWorkspaceViewDef, {
  slots: {
    wrap: PeerWorkspaceWrap,
    titlebar: PeerWorkspaceTitlebar,
    main: PeerWorkspaceMain,
  },
});
