import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, rename, rm, stat } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { PeerWorkspace } from '@main/remote-control/remote-control-server';

const REQUEST_TIMEOUT_MS = 15_000;
export const DEVICE_COOKIE_NAME = 'emjosh_device';

export type PeerTarget = { url: string; token: string };

/** `mac.tailnet.ts.net:8443` or a full URL, as an origin without a trailing slash. */
export function normalizePeerUrl(input: string): string {
  const trimmed = input.trim();
  const url = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
  return url.origin;
}

/** The device token a pairing response sets as its cookie. */
export function tokenFromSetCookie(setCookie: readonly string[]): string | null {
  for (const header of setCookie) {
    const match = new RegExp(`^${DEVICE_COOKIE_NAME}=([^;]+)`).exec(header);
    if (match) return match[1]!;
  }
  return null;
}

export class PeerRequestError extends Error {
  constructor(
    readonly status: number,
    message: string
  ) {
    super(message);
  }
}

async function request(
  target: PeerTarget,
  path: string,
  init: RequestInit & { timeoutMs?: number } = {}
): Promise<Response> {
  const { timeoutMs = REQUEST_TIMEOUT_MS, ...rest } = init;
  let response: Response;
  try {
    const headers = new Headers(rest.headers);
    headers.set('Authorization', `Bearer ${target.token}`);
    response = await fetch(`${target.url}${path}`, {
      ...rest,
      headers,
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    throw new PeerRequestError(0, describeNetworkError(error));
  }
  if (!response.ok) {
    const text = (await response.text().catch(() => '')).trim();
    throw new PeerRequestError(
      response.status,
      response.status === 401
        ? 'This computer is no longer paired with it. Pair again.'
        : text || `Request failed (${response.status})`
    );
  }
  return response;
}

function describeNetworkError(error: unknown): string {
  const name = (error as Error)?.name;
  if (name === 'TimeoutError' || name === 'AbortError') return 'It did not answer in time.';
  return 'It could not be reached. Check that it is on, on the tailnet, and has remote control turned on.';
}

/** Pairs with a computer: exchanges the code for a device token, and reads its name. */
export async function pairWithPeer(input: {
  url: string;
  code: string;
  deviceName: string;
}): Promise<{ token: string; computer: string }> {
  let response: Response;
  try {
    response = await fetch(`${input.url}/api/pair`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: input.code.trim(), name: input.deviceName }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (error) {
    throw new PeerRequestError(0, describeNetworkError(error));
  }
  if (!response.ok) {
    throw new PeerRequestError(
      response.status,
      response.status === 403
        ? 'That code did not work. Create a new one on the other computer and try again.'
        : `Pairing failed (${response.status})`
    );
  }
  const token = tokenFromSetCookie(response.headers.getSetCookie());
  if (!token) throw new PeerRequestError(502, 'The computer did not return a device token.');
  const info = await peerInfo({ url: input.url, token });
  return { token, computer: info.computer };
}

export async function peerInfo(target: PeerTarget): Promise<{ computer: string; version: string }> {
  return (await (await request(target, '/api/peer/info')).json()) as {
    computer: string;
    version: string;
  };
}

export async function peerWorkspaces(target: PeerTarget): Promise<PeerWorkspace[]> {
  return (await (await request(target, '/api/peer/workspaces')).json()) as PeerWorkspace[];
}

export async function sendToPeerWorkspace(
  target: PeerTarget,
  input: {
    workspaceId: string;
    message: string;
    conversationId?: string;
    placement?: string;
    from: { computer: string; workspace?: string };
  }
): Promise<{ workspaceId: string; conversationId: string }> {
  const response = await request(target, '/api/peer/send', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  return (await response.json()) as { workspaceId: string; conversationId: string };
}

/** Copies a local file to the computer: to `remotePath`, else into its transfers inbox. */
export async function uploadToPeer(
  target: PeerTarget,
  input: { localPath: string; remotePath?: string; overwrite?: boolean }
): Promise<{ path: string; bytes: number }> {
  const info = await stat(input.localPath);
  if (!info.isFile()) throw new Error(`${input.localPath} is not a file.`);
  const query = new URLSearchParams({ name: basename(input.localPath) });
  if (input.remotePath) query.set('path', input.remotePath);
  if (input.overwrite) query.set('overwrite', '1');
  const response = await request(target, `/api/peer/file?${query}`, {
    method: 'PUT',
    headers: { 'Content-Length': String(info.size), 'Content-Type': 'application/octet-stream' },
    body: Readable.toWeb(createReadStream(input.localPath)) as unknown as BodyInit,
    // @ts-expect-error Node's fetch needs `duplex` to stream a request body.
    duplex: 'half',
    timeoutMs: Math.max(60_000, info.size / 200_000),
  });
  return (await response.json()) as { path: string; bytes: number };
}

/** Copies a file from the computer to `localPath`, else into `inbox` under its own name. */
export async function downloadFromPeer(
  target: PeerTarget,
  input: { remotePath: string; localPath?: string; inbox: string; overwrite?: boolean }
): Promise<{ path: string; bytes: number }> {
  const response = await request(
    target,
    `/api/peer/file?${new URLSearchParams({ path: input.remotePath })}`,
    { timeoutMs: 6 * 60 * 60_000 }
  );
  if (!response.body) throw new Error('The computer sent no file.');
  const destination = input.localPath ?? join(input.inbox, basename(input.remotePath));
  if (
    !input.overwrite &&
    (await stat(destination).then(
      () => true,
      () => false
    ))
  ) {
    await response.body.cancel();
    throw new Error(`${destination} already exists; pass overwrite to replace it.`);
  }
  await mkdir(dirname(destination), { recursive: true });
  const temporary = `${destination}.${process.pid}.part`;
  try {
    await pipeline(
      Readable.fromWeb(response.body as Parameters<typeof Readable.fromWeb>[0]),
      createWriteStream(temporary)
    );
    await rename(temporary, destination);
  } catch (error) {
    await rm(temporary, { force: true });
    throw error;
  }
  return { path: destination, bytes: (await stat(destination)).size };
}
