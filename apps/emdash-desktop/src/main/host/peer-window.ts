import { BrowserWindow, nativeTheme, session } from 'electron';
import { peerColor } from '@core/features/peers/api/contract';
import { PRODUCT_NAME } from '@core/primitives/app-identity/api/app-identity';
import { registerExternalLinkHandlers } from '@main/host/externalLinks';
import { DEVICE_COOKIE_NAME } from '@main/peers/peer-client';
import type { PeerHost } from '@main/peers/peer-hosts-store';

const windows = new Map<string, BrowserWindow>();

/**
 * Painted over the remote app so it is never mistaken for this computer's: a coloured frame in
 * the computer's colour and its name in a small pill. Ignores the pointer.
 */
export function frameScript(name: string, color: string): string {
  return `(() => {
  const id = '__emjosh_peer_frame__';
  if (document.getElementById(id)) return;
  const frame = document.createElement('div');
  frame.id = id;
  frame.style.cssText = 'position:fixed;inset:0;z-index:2147483647;pointer-events:none;box-shadow:inset 0 0 0 3px ${color}';
  const pill = document.createElement('div');
  pill.textContent = ${JSON.stringify(`On ${name}`)};
  pill.style.cssText = 'position:absolute;top:0;left:50%;transform:translateX(-50%);padding:1px 10px 2px;border-radius:0 0 8px 8px;background:${color};color:#fff;font:600 11px system-ui,sans-serif;letter-spacing:.02em';
  frame.append(pill);
  document.documentElement.append(frame);
})();`;
}

/** Opens (or focuses) the window onto another computer's app, signed in with its device token. */
export async function openPeerWindow(
  host: PeerHost & { token: string },
  workspace?: { projectId: string; workspaceId: string }
): Promise<void> {
  const color = peerColor(host.colorIndex);
  const target = workspace
    ? `${host.url}/?open=${encodeURIComponent(
        JSON.stringify({
          type: 'emjosh-open',
          target: { kind: 'task', projectId: workspace.projectId, taskId: workspace.workspaceId },
        })
      )}`
    : `${host.url}/`;

  const existing = windows.get(host.id);
  if (existing && !existing.isDestroyed()) {
    if (existing.isMinimized()) existing.restore();
    existing.focus();
    if (workspace) void existing.loadURL(target);
    return;
  }

  const partition = session.fromPartition(`persist:peer-${host.id}`);
  const origin = new URL(host.url);
  await partition.cookies.set({
    url: host.url,
    name: DEVICE_COOKIE_NAME,
    value: host.token,
    httpOnly: true,
    secure: true,
    sameSite: 'lax',
    expirationDate: Math.floor(Date.now() / 1000) + 365 * 24 * 3600,
  });

  const window = new BrowserWindow({
    width: 1300,
    height: 860,
    minWidth: 700,
    minHeight: 500,
    title: `${PRODUCT_NAME} — ${host.name}`,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#111111' : '#fcfcfc',
    webPreferences: {
      partition: `persist:peer-${host.id}`,
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
    },
  });
  windows.set(host.id, window);
  window.on('closed', () => windows.delete(host.id));

  const frame = () => void window.webContents.executeJavaScript(frameScript(host.name, color));
  window.webContents.on('dom-ready', frame);
  window.webContents.on('did-navigate-in-page', frame);
  // The page sets its own title; keep the computer's name in it.
  window.on('page-title-updated', (event, title) => {
    event.preventDefault();
    window.setTitle(`${title} — ${host.name}`);
  });
  registerExternalLinkHandlers(window, origin.origin);
  await window.loadURL(target);
}
