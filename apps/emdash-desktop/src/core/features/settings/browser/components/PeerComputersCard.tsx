import { SettingsCard } from '@emdash/ui/react/patterns';
import { Button, Input, SeparatedList, toast } from '@emdash/ui/react/primitives';
import { useEffect, useState } from 'react';
import { getPeersClient } from '@core/features/peers/api/browser/client';
import {
  refreshPeerOverview,
  usePeerOverview,
} from '@core/features/peers/api/browser/peer-overview-store';
import { SettingRow } from '@core/features/settings/browser/components/SettingRow';
import { PRODUCT_NAME } from '@core/primitives/app-identity/api/app-identity';

/** Settings → General → Other computers: pair with and open the user's other copies of the app. */
export function PeerComputersCard() {
  const { computerName, computers } = usePeerOverview();
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (computerName) setName(computerName);
  }, [computerName]);

  const act = async (action: () => Promise<unknown>, failure: string) => {
    setBusy(true);
    try {
      await action();
      await refreshPeerOverview();
    } catch (error) {
      toast.error(failure, {
        description: error instanceof Error ? error.message : String(error),
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <SettingsCard>
      <SeparatedList gap="1rem" direction="column">
        <SettingRow
          title="This computer's name"
          description="How your other computers label this one, on windows, messages and files from here."
          control={
            <div className="flex items-center gap-2">
              <Input
                value={name}
                onChange={(event) => setName(event.target.value)}
                className="w-48"
              />
              <Button
                variant="secondary"
                size="sm"
                disabled={busy || !name.trim() || name.trim() === computerName}
                onClick={() =>
                  void act(async () => (await getPeersClient()).setComputerName({ name }), 'Rename')
                }
              >
                Save
              </Button>
            </div>
          }
        />
        {computers.map(({ computer, reachable, error, workspaces }) => (
          <SettingRow
            key={computer.id}
            title={
              <span className="flex items-center gap-2">
                <span className="size-2.5 rounded-full" style={{ background: computer.color }} />
                {computer.name}
              </span>
            }
            description={`${computer.url} · ${
              reachable ? `${workspaces.filter((w) => !w.archived).length} open workspaces` : error
            }`}
            control={
              <div className="flex items-center gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={busy || !reachable}
                  onClick={() =>
                    void act(async () => (await getPeersClient()).open({ id: computer.id }), 'Open')
                  }
                >
                  Open
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={busy}
                  onClick={() =>
                    void act(
                      async () => (await getPeersClient()).remove({ id: computer.id }),
                      'Remove'
                    )
                  }
                >
                  Remove
                </Button>
              </div>
            }
          />
        ))}
        <SettingRow
          title="Pair with another computer"
          description={`On the other computer, turn on Remote control and Serve on tailnet (Settings → Remote control), then Create code. Enter its address and the code here. Its workspaces then show in the sidebar, and agents here can message them and copy files. Pair the other way too so its agents can reach this one.`}
          control={
            <div className="flex flex-col items-end gap-2">
              <Input
                value={url}
                placeholder="https://mac.tailnet.ts.net:8443"
                onChange={(event) => setUrl(event.target.value)}
                className="w-72"
                aria-label={`Address of the other ${PRODUCT_NAME}`}
              />
              <div className="flex items-center gap-2">
                <Input
                  value={code}
                  placeholder="000000"
                  inputMode="numeric"
                  maxLength={6}
                  onChange={(event) => setCode(event.target.value)}
                  className="w-28 text-center font-mono tracking-widest"
                  aria-label="Pairing code"
                />
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={busy || !url.trim() || code.trim().length < 6}
                  onClick={() =>
                    void act(async () => {
                      const paired = await (await getPeersClient()).pair({ url, code });
                      setUrl('');
                      setCode('');
                      toast.success(`Paired with ${paired.name}`);
                    }, 'Pairing')
                  }
                >
                  Pair
                </Button>
              </div>
            </div>
          }
        />
      </SeparatedList>
    </SettingsCard>
  );
}
