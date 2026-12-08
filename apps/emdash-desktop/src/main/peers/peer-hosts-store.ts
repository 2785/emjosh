import { randomBytes } from 'node:crypto';
import { chmod, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

/** Seals the device tokens kept on disk (the OS keychain in the app). */
export type TokenVault = {
  encrypt(plain: string): string;
  decrypt(sealed: string): string;
};

export type PeerHost = {
  id: string;
  /** What the user calls this computer; also the label on its windows and workspaces. */
  name: string;
  /** Where its remote control is served, e.g. `https://mac.tailnet.ts.net:8443`. */
  url: string;
  /** Index into the app's palette; stable per host. */
  colorIndex: number;
  addedAt: number;
};

type StoredHost = PeerHost & { token: string };

type State = {
  /** This computer's name, when the user set one; the machine's hostname otherwise. */
  computerName?: string;
  hosts: StoredHost[];
};

/** The other computers this one is paired with, and the tokens to reach them. */
export class PeerHostsStore {
  private state: State | null = null;

  constructor(
    private readonly file: string,
    private readonly vault: TokenVault
  ) {}

  async load(): Promise<State> {
    if (this.state) return this.state;
    try {
      const parsed = JSON.parse(await readFile(this.file, 'utf8')) as Partial<State>;
      this.state = {
        computerName: typeof parsed.computerName === 'string' ? parsed.computerName : undefined,
        hosts: Array.isArray(parsed.hosts) ? parsed.hosts : [],
      };
    } catch {
      this.state = { hosts: [] };
    }
    return this.state;
  }

  async list(): Promise<PeerHost[]> {
    return (await this.load()).hosts.map(({ token: _token, ...host }) => host);
  }

  async get(id: string): Promise<(PeerHost & { token: string }) | null> {
    const host = (await this.load()).hosts.find((candidate) => candidate.id === id);
    return host ? { ...host, token: this.vault.decrypt(host.token) } : null;
  }

  async add(input: { name: string; url: string; token: string }): Promise<PeerHost> {
    const state = await this.load();
    const host: StoredHost = {
      id: randomBytes(6).toString('hex'),
      name: input.name,
      url: input.url,
      colorIndex: nextColorIndex(state.hosts),
      addedAt: Date.now(),
      token: this.vault.encrypt(input.token),
    };
    state.hosts.push(host);
    await this.save();
    const { token: _token, ...visible } = host;
    return visible;
  }

  async remove(id: string): Promise<boolean> {
    const state = await this.load();
    const before = state.hosts.length;
    state.hosts = state.hosts.filter((host) => host.id !== id);
    if (state.hosts.length === before) return false;
    await this.save();
    return true;
  }

  async rename(id: string, name: string): Promise<void> {
    const host = (await this.load()).hosts.find((candidate) => candidate.id === id);
    if (!host) return;
    host.name = name;
    await this.save();
  }

  async setComputerName(name: string | undefined): Promise<void> {
    (await this.load()).computerName = name?.trim() || undefined;
    await this.save();
  }

  private async save(): Promise<void> {
    if (!this.state) return;
    await mkdir(dirname(this.file), { recursive: true });
    const temporary = `${this.file}.${process.pid}.tmp`;
    await writeFile(temporary, JSON.stringify(this.state, null, 2), { mode: 0o600 });
    await rename(temporary, this.file);
    await chmod(this.file, 0o600);
  }
}

/** The lowest palette slot not used by another host, so neighbours differ. */
function nextColorIndex(hosts: readonly PeerHost[]): number {
  const used = new Set(hosts.map((host) => host.colorIndex));
  let index = 0;
  while (used.has(index)) index++;
  return index;
}
