import { session, type WebContents } from 'electron';
import { DEVICE_COOKIE_NAME } from '@main/peers/peer-client';
import type { PeerHost } from '@main/peers/peer-hosts-store';
import type { WebviewAttachParams } from './browser/webview-security';

/** Partition name → the origin its webview may load (the paired computer's remote control). */
const embedOrigins = new Map<string, string>();

const partitionName = (hostId: string) => `persist:peer-${hostId}`;

/**
 * Signs a partition in to a paired computer's app with its device token, so a webview in this
 * window can show that computer's Emjosh the way the web app does. Returns the partition.
 */
export async function preparePeerEmbed(host: PeerHost & { token: string }): Promise<string> {
  const partition = partitionName(host.id);
  const ses = session.fromPartition(partition);
  await ses.cookies.set({
    url: host.url,
    name: DEVICE_COOKIE_NAME,
    value: host.token,
    httpOnly: true,
    secure: true,
    sameSite: 'lax',
    expirationDate: Math.floor(Date.now() / 1000) + 365 * 24 * 3600,
  });
  // The remote app asks for few permissions; clipboard writes and notifications are enough.
  ses.setPermissionRequestHandler((_contents, permission, callback) =>
    callback(permission === 'clipboard-sanitized-write' || permission === 'notifications')
  );
  embedOrigins.set(partition, new URL(host.url).origin);
  return partition;
}

export function isPeerPartition(partition: unknown): boolean {
  return typeof partition === 'string' && embedOrigins.has(partition);
}

/** Whether a webview's contents belong to a peer partition, not an in-app browser tab. */
export function isPeerWebContents(contents: WebContents): boolean {
  return [...embedOrigins.keys()].some(
    (partition) => session.fromPartition(partition) === contents.session
  );
}

/** Whether a webview may attach: a prepared peer partition, loading only that computer's origin. */
export function validatePeerWebview(params: WebviewAttachParams): boolean {
  const partition = typeof params.partition === 'string' ? params.partition : '';
  const origin = embedOrigins.get(partition);
  if (!origin || typeof params.src !== 'string') return false;
  try {
    return new URL(params.src).origin === origin;
  } catch {
    return false;
  }
}
