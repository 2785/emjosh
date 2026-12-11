import { join } from 'node:path';
import { app, BrowserWindow, nativeTheme } from 'electron';
import devIcon from '@/assets/images/emjosh/emjosh.png?asset';
import { desktopHostEvents } from '@core/features/workbench/node';
import { PRODUCT_NAME } from '@core/primitives/app-identity/api/app-identity';
import { registerExternalLinkHandlers } from '@main/host/externalLinks';
import { APP_ORIGIN } from './protocol';
import { showMainWindow } from './window';

let overviewWindow: BrowserWindow | null = null;

/**
 * Opens (or brings forward) the overview in a window of its own: the same app, started in a mode
 * that shows only the overview. Opening a workspace from it goes to the main window.
 */
export function openOverviewWindow(): BrowserWindow {
  if (overviewWindow && !overviewWindow.isDestroyed()) {
    if (overviewWindow.isMinimized()) overviewWindow.restore();
    overviewWindow.show();
    overviewWindow.focus();
    return overviewWindow;
  }

  const window = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 720,
    minHeight: 480,
    title: `${PRODUCT_NAME} — Overview`,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#111111' : '#fcfcfc',
    ...(import.meta.env.DEV && { icon: devIcon }),
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: false,
      preload: join(app.getAppPath(), 'out', 'preload', 'index.mjs'),
    },
  });
  overviewWindow = window;
  window.on('closed', () => {
    overviewWindow = null;
  });
  if (process.platform !== 'darwin') window.setMenuBarVisibility(false);

  const base = import.meta.env.DEV
    ? process.env.ELECTRON_RENDERER_URL!
    : `${APP_ORIGIN}/index.html`;
  const url = new URL(base);
  url.searchParams.set('overview', '1');
  registerExternalLinkHandlers(window, url.origin);
  void window.loadURL(url.href);
  return window;
}

/** Brings the main window forward and has it open the workspace. */
export function openTaskInMainWindow(projectId: string, taskId: string): void {
  showMainWindow();
  desktopHostEvents.emit(undefined, { type: 'open-task', projectId, taskId });
}
