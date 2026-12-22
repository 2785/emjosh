import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, readFile, rename, rm } from 'node:fs/promises';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { dirname, extname, join, normalize, sep } from 'node:path';
import type { Duplex } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { Unsubscribe } from '@emdash/shared';
import { socketTransport, type SocketLike, type WireTransport } from '@emdash/wire/rpc';
import { WebSocketServer } from 'ws';
import { createCompressor } from './compression';
import { fileSize, PeerFileError, type TransferPolicy } from './peer-files';
import type { RemoteControlStore, RemoteDevice } from './remote-control-store';
import {
  REMOTE_SHIM_JS,
  SERVICE_WORKER_JS,
  headTags,
  pairingPage,
  webManifest,
} from './web-assets';
import type { PushSubscriptionJson } from './web-push';

export const DEVICE_COOKIE = 'emjosh_device';
const MAX_JSON_BODY = 64 * 1024;

const CONTENT_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.wasm': 'application/wasm',
  '.map': 'application/json',
};

/** A workspace as another computer sees it. */
export type PeerWorkspace = {
  id: string;
  name: string;
  projectId: string;
  projectName: string;
  branch: string | null;
  agentStatus: string | null;
  lastActivityAt: string | null;
  archived: boolean;
  label?: string;
};

/** What this computer offers its paired computers beyond the UI: workspaces, messages, files. */
export type PeerApi = {
  /** This computer's name as its owner knows it. */
  computerName(): Promise<string>;
  version: string;
  listWorkspaces(): Promise<PeerWorkspace[]>;
  /** Types a message into a workspace's chat, marked as coming from a workspace elsewhere. */
  sendMessage(input: {
    workspaceId: string;
    message: string;
    conversationId?: string;
    placement?: 'auto' | 'queue' | 'steer' | 'interrupt';
    from: { computer: string; workspace?: string };
  }): Promise<{ workspaceId: string; conversationId: string }>;
  transfers: TransferPolicy;
};

export type RemoteControlServerOptions = {
  port: number;
  /** The built renderer (`out/renderer`): the remote app is the desktop UI. */
  rendererRoot: string;
  iconFile: string;
  productName: string;
  store: RemoteControlStore;
  peer?: PeerApi;
  /**
   * Serves the desktop wire over a transport. A `browser` (this computer's user in the web app)
   * gets what the window gets; another `computer` gets only what is this computer's own.
   */
  serveWire(transport: WireTransport, client: 'browser' | 'computer'): Unsubscribe;
  onError?(error: unknown): void;
};

export type RemoteControlServer = {
  readonly port: number;
  close(): Promise<void>;
};

/**
 * The remote control web app on 127.0.0.1: the desktop renderer with the wire over a WebSocket
 * at `/wire`, for paired devices only. It never listens beyond loopback; remote access comes
 * through Tailscale Serve, which terminates HTTPS on the tailnet and proxies here.
 */
export async function startRemoteControlServer(
  options: RemoteControlServerOptions
): Promise<RemoteControlServer> {
  const root = normalize(options.rendererRoot);
  // The wire is JSON with much repetition: compressed it is a fraction of the size on a phone.
  const sockets = new WebSocketServer({
    noServer: true,
    maxPayload: 32 * 1024 * 1024,
    perMessageDeflate: { threshold: 1024 },
  });
  const compress = createCompressor();
  const connections = new Set<() => void>();

  const server: Server = createServer((request, response) => {
    handleRequest(request, response).catch((error: unknown) => {
      options.onError?.(error);
      if (!response.headersSent) send(response, 500, 'text/plain', 'Internal error');
      else response.end();
    });
  });

  async function deviceFor(request: IncomingMessage): Promise<RemoteDevice | null> {
    return options.store.authenticate(cookie(request, DEVICE_COOKIE) ?? bearer(request));
  }

  /**
   * Computer-to-computer calls. They accept the device token as a bearer header only, never the
   * cookie, so a web page can't drive them with the browser's cookie.
   */
  async function handlePeer(
    path: string,
    url: URL,
    request: IncomingMessage,
    response: ServerResponse
  ) {
    const peer = options.peer;
    if (!peer || !(await options.store.authenticate(bearer(request)))) {
      return send(response, 401, 'text/plain', 'Not paired');
    }
    try {
      if (path === '/api/peer/info' && request.method === 'GET') {
        return sendJson(response, 200, {
          computer: await peer.computerName(),
          version: peer.version,
        });
      }
      if (path === '/api/peer/workspaces' && request.method === 'GET') {
        return sendJson(response, 200, await peer.listWorkspaces());
      }
      if (path === '/api/peer/send' && request.method === 'POST') {
        const body = (await readJson(request)) as {
          workspaceId?: unknown;
          message?: unknown;
          conversationId?: unknown;
          placement?: unknown;
          from?: { computer?: unknown; workspace?: unknown };
        } | null;
        if (
          typeof body?.workspaceId !== 'string' ||
          typeof body.message !== 'string' ||
          !body.message.trim() ||
          typeof body.from?.computer !== 'string'
        ) {
          return send(response, 400, 'text/plain', 'Invalid message');
        }
        const placement = ['auto', 'queue', 'steer', 'interrupt'].includes(String(body.placement))
          ? (body.placement as 'auto' | 'queue' | 'steer' | 'interrupt')
          : undefined;
        return sendJson(
          response,
          200,
          await peer.sendMessage({
            workspaceId: body.workspaceId,
            message: body.message,
            conversationId:
              typeof body.conversationId === 'string' ? body.conversationId : undefined,
            placement,
            from: {
              computer: body.from.computer,
              workspace: typeof body.from.workspace === 'string' ? body.from.workspace : undefined,
            },
          })
        );
      }
      if (path === '/api/peer/file') {
        if (request.method === 'GET') {
          const file = await peer.transfers.resolveFile(url.searchParams.get('path') ?? '');
          const size = await fileSize(file);
          if (size === null) return send(response, 404, 'text/plain', 'No such file');
          response.writeHead(200, {
            'Content-Type': 'application/octet-stream',
            'Content-Length': size,
            'Cache-Control': 'no-store',
          });
          return await pipeline(createReadStream(file), response);
        }
        if (request.method === 'PUT') {
          const requested = url.searchParams.get('path');
          const file = requested
            ? await peer.transfers.resolveFile(requested)
            : await peer.transfers.inboxPath(url.searchParams.get('name') ?? '');
          if (url.searchParams.get('overwrite') !== '1' && (await fileSize(file)) !== null) {
            return send(response, 409, 'text/plain', 'The file already exists');
          }
          const temporary = `${file}.${process.pid}.part`;
          await mkdir(dirname(file), { recursive: true });
          try {
            await pipeline(request, createWriteStream(temporary, { mode: 0o600 }));
            await rename(temporary, file);
          } catch (error) {
            await rm(temporary, { force: true });
            throw error;
          }
          return sendJson(response, 200, { path: file, bytes: await fileSize(file) });
        }
      }
      return send(response, 404, 'text/plain', 'Not found');
    } catch (error) {
      if (error instanceof PeerFileError)
        return send(response, error.status, 'text/plain', error.message);
      options.onError?.(error);
      if (response.headersSent) return response.destroy();
      return send(
        response,
        500,
        'text/plain',
        error instanceof Error ? error.message : 'Internal error'
      );
    }
  }

  async function handleRequest(request: IncomingMessage, response: ServerResponse) {
    const url = new URL(request.url ?? '/', 'http://localhost');
    const path = url.pathname;

    // Reachable without pairing: the pairing flow and what installing the app needs.
    if (path === '/pair' && request.method === 'GET') {
      return send(response, 200, 'text/html; charset=utf-8', pairingPage(options.productName));
    }
    if (path === '/api/pair' && request.method === 'POST') {
      const body = (await readJson(request)) as { code?: unknown; name?: unknown } | null;
      const paired =
        typeof body?.code === 'string'
          ? await options.store.pair(body.code, typeof body.name === 'string' ? body.name : '')
          : null;
      if (!paired) return send(response, 403, 'text/plain', 'Invalid or expired code');
      response.setHeader('Set-Cookie', deviceCookie(paired.token));
      return send(response, 204, 'text/plain', '');
    }
    if (path === '/manifest.webmanifest') {
      return send(response, 200, 'application/manifest+json', webManifest(options.productName));
    }
    if (path === '/icon.png') {
      return send(response, 200, 'image/png', await readFile(options.iconFile), 'max-age=86400');
    }

    const device = await deviceFor(request);
    if (!device) {
      if (path.startsWith('/api/')) return send(response, 401, 'text/plain', 'Not paired');
      response.writeHead(302, { Location: '/pair' });
      return response.end();
    }

    if (path.startsWith('/api/peer/')) return handlePeer(path, url, request, response);

    if (path === '/remote-shim.js')
      return send(response, 200, CONTENT_TYPES['.js']!, REMOTE_SHIM_JS);
    if (path === '/sw.js') {
      response.setHeader('Service-Worker-Allowed', '/');
      return send(response, 200, CONTENT_TYPES['.js']!, SERVICE_WORKER_JS, 'no-cache');
    }
    if (path === '/api/push/key') {
      return send(response, 200, 'text/plain', (await options.store.load()).vapid.publicKey);
    }
    if (path === '/api/push/subscribe' && request.method === 'POST') {
      const subscription = (await readJson(request)) as PushSubscriptionJson | null;
      if (
        !subscription ||
        typeof subscription.endpoint !== 'string' ||
        !subscription.endpoint.startsWith('https://') ||
        typeof subscription.keys?.p256dh !== 'string' ||
        typeof subscription.keys?.auth !== 'string'
      ) {
        return send(response, 400, 'text/plain', 'Invalid subscription');
      }
      await options.store.setPush(device.id, {
        endpoint: subscription.endpoint,
        keys: { p256dh: subscription.keys.p256dh, auth: subscription.keys.auth },
      });
      return send(response, 204, 'text/plain', '');
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return send(response, 405, 'text/plain', 'Method not allowed');
    }
    if (path === '/' || path === '/index.html') {
      // Keeps the cookie a year past the last visit, and brings older cookies to its current form.
      response.setHeader('Set-Cookie', deviceCookie(cookie(request, DEVICE_COOKIE)!));
    }
    return serveRenderer(path, request, response);
  }

  async function serveRenderer(path: string, request: IncomingMessage, response: ServerResponse) {
    const relative = decodeURIComponent(path).replace(/^\/+/, '') || 'index.html';
    let file = normalize(join(root, relative));
    if (!file.startsWith(root + sep)) return send(response, 403, 'text/plain', 'Forbidden');
    let body: Buffer;
    try {
      body = await readFile(file);
    } catch {
      // Unknown paths are app routes: serve the app.
      file = join(root, 'index.html');
      body = await readFile(file);
    }
    const type = CONTENT_TYPES[extname(file)] ?? 'application/octet-stream';
    const reply = async (content: Buffer, cache: string, cacheKey?: string) => {
      const encoded = await compress(content, type, request.headers['accept-encoding'], cacheKey);
      response.setHeader('Vary', 'Accept-Encoding');
      if (encoded) response.setHeader('Content-Encoding', encoded.encoding);
      send(response, 200, type, encoded?.body ?? content, cache);
    };
    if (file.endsWith('index.html')) {
      const html = body
        .toString('utf8')
        .replace('<head>', `<head>${headTags(options.productName)}`)
        // Use the whole screen around the notch, and shrink with the on-screen keyboard.
        .replace(
          /<meta name="viewport"[^>]*>/,
          '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content">'
        );
      return reply(Buffer.from(html), 'no-cache');
    }
    // Hashed bundle files never change; everything else revalidates.
    const hashed = relative.startsWith('assets/');
    const cache = hashed ? 'public, max-age=31536000, immutable' : 'no-cache';
    return reply(body, cache, hashed ? file : undefined);
  }

  server.on('upgrade', (request: IncomingMessage, socket: Duplex, head: Buffer) => {
    void (async () => {
      const url = new URL(request.url ?? '/', 'http://localhost');
      const device = url.pathname === '/wire' ? await deviceFor(request) : null;
      // The cookie alone would let another site's page open the socket; require our origin.
      if (!device || !sameOrigin(request)) {
        socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
        socket.destroy();
        return;
      }
      sockets.handleUpgrade(request, socket, head, (ws) => {
        // Computers authenticate with a bearer token, browsers with the device cookie.
        const stop = options.serveWire(
          socketTransport(ws as unknown as SocketLike),
          bearer(request) ? 'computer' : 'browser'
        );
        const end = () => {
          connections.delete(end);
          stop();
        };
        connections.add(end);
        ws.on('close', end);
        // Keep idle connections alive through proxies and notice dead ones.
        const ping = setInterval(() => ws.ping(), 30_000);
        ws.on('close', () => clearInterval(ping));
      });
    })().catch((error: unknown) => {
      options.onError?.(error);
      socket.destroy();
    });
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(options.port, '127.0.0.1', () => {
      server.off('error', reject);
      resolve();
    });
  });
  server.on('error', (error) => options.onError?.(error));

  return {
    port: options.port,
    async close() {
      for (const end of [...connections]) end();
      for (const client of sockets.clients) client.terminate();
      sockets.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

/**
 * The device cookie. `Lax`, not `Strict`: Chrome withholds `Strict` cookies when an installed
 * web app is opened from the home screen or a notification (it counts as arriving from outside),
 * which would ask a paired device to pair again. Cross-site POSTs still don't carry `Lax`
 * cookies, and the WebSocket checks its origin.
 */
export function deviceCookie(token: string): string {
  return `${DEVICE_COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=31536000`;
}

function send(
  response: ServerResponse,
  status: number,
  type: string,
  body: string | Buffer,
  cache = 'no-store'
): void {
  response.writeHead(status, {
    'Content-Type': type,
    'Cache-Control': cache,
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
  });
  response.end(body);
}

function sendJson(response: ServerResponse, status: number, body: unknown): void {
  send(response, status, 'application/json', JSON.stringify(body));
}

function bearer(request: IncomingMessage): string | undefined {
  const header = request.headers.authorization;
  return typeof header === 'string' && header.startsWith('Bearer ') ? header.slice(7) : undefined;
}

function cookie(request: IncomingMessage, name: string): string | undefined {
  for (const part of (request.headers.cookie ?? '').split(';')) {
    const [key, ...value] = part.trim().split('=');
    if (key === name) return value.join('=');
  }
  return undefined;
}

/** Whether a request's Origin is the host it was sent to (as Tailscale Serve forwards it). */
export function sameOrigin(request: IncomingMessage): boolean {
  const origin = request.headers.origin;
  const host = request.headers['x-forwarded-host'] ?? request.headers.host;
  if (!origin || typeof host !== 'string') return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

async function readJson(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    size += (chunk as Buffer).length;
    if (size > MAX_JSON_BODY) return null;
    chunks.push(chunk as Buffer);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    return null;
  }
}
