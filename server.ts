import crypto from 'crypto';
import dotenv from 'dotenv';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  DEFAULT_ROUTER_HOST,
  DEFAULT_ROUTER_USER,
  isHostAllowed,
  parseAllowedHosts,
  validateLoginInput,
} from './src/shared/openwrtUtils.ts';
import type { ConnectionMode, LoginPayload, ServerConfigInfo } from './src/shared/types.ts';
import {
  disconnectOpenWrtClient,
  fetchOpenWrtSnapshot,
  openwrtLogin,
  openwrtLogout,
  rebootOpenWrtRouter,
  toggleOpenWrtInterface,
} from './server/openwrtClient.ts';
import type { LiveConnectionContext } from './server/openwrtClient.ts';
import { RouterSimulationEngine } from './server/simulationEngine.ts';
import { LiveUsageStore } from './server/usageStore.ts';
import { isValidDimension, isValidGranularity } from './src/shared/usageUtils.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT ?? 3000);
const SESSION_TTL_MS = 2 * 60 * 60 * 1000;
const ALLOWED_HOSTS_RAW = process.env.OPENWRT_ALLOWED_HOSTS ?? DEFAULT_ROUTER_HOST;
const DEFAULT_PROTOCOL: 'http' | 'https' =
  process.env.OPENWRT_PROTOCOL === 'https' ? 'https' : 'http';

interface ServerSession {
  token: string;
  host: string;
  username: string;
  protocol: 'http' | 'https';
  mode: ConnectionMode;
  createdAt: number;
  lastAccessAt: number;
  live?: LiveConnectionContext;
  sim?: RouterSimulationEngine;
  usageStore?: LiveUsageStore;
}

const sessions = new Map<string, ServerSession>();
const liveUsageStores = new Map<string, LiveUsageStore>();

function getOrCreateUsageStore(host: string): LiveUsageStore {
  let store = liveUsageStores.get(host);
  if (!store) {
    store = new LiveUsageStore(host);
    liveUsageStores.set(host, store);
  }
  return store;
}

function sweepExpiredSessions(): void {
  const now = Date.now();
  for (const [token, session] of sessions.entries()) {
    if (now - session.lastAccessAt > SESSION_TTL_MS) {
      sessions.delete(token);
    }
  }
}

function getBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || typeof header !== 'string') {
    return null;
  }
  const match = /^Bearer\s+([A-Za-z0-9_-]{32,128})$/.exec(header.trim());
  return match ? match[1] : null;
}

interface AuthedRequest extends Request {
  routerSession?: ServerSession;
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  sweepExpiredSessions();
  const token = getBearerToken(req);
  if (!token) {
    res.status(401).json({
      code: 'UNAUTHORIZED',
      error: 'Sesi tidak ditemukan. Silakan masuk kembali.',
    });
    return;
  }
  const session = sessions.get(token);
  if (!session) {
    res.status(401).json({
      code: 'SESSION_EXPIRED',
      error: 'Sesi telah berakhir. Silakan masuk kembali.',
    });
    return;
  }
  session.lastAccessAt = Date.now();
  req.routerSession = session;
  next();
}

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '64kb' }));

app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  next();
});

app.get('/api/config', (_req, res) => {
  const allowedHosts = parseAllowedHosts(ALLOWED_HOSTS_RAW);
  const config: ServerConfigInfo = {
    defaultHost: allowedHosts[0] ?? DEFAULT_ROUTER_HOST,
    defaultUsername: DEFAULT_ROUTER_USER,
    defaultProtocol: DEFAULT_PROTOCOL,
    allowedHosts,
  };
  res.json(config);
});

app.post('/api/auth/login', async (req: Request, res: Response) => {
  sweepExpiredSessions();
  const body = (req.body ?? {}) as Partial<LoginPayload>;
  const validation = validateLoginInput(body);
  if (!validation.valid) {
    res.status(400).json({
      code: 'INVALID_INPUT',
      error: Object.values(validation.fieldErrors)[0] ?? 'Data login tidak valid.',
      fieldErrors: validation.fieldErrors,
    });
    return;
  }

  const host = (body.host ?? '').trim();
  const username = (body.username ?? '').trim();
  const password = body.password ?? '';
  const protocol: 'http' | 'https' = body.protocol === 'https' ? 'https' : 'http';
  const mode: ConnectionMode = body.mode === 'simulation' ? 'simulation' : 'live';
  const port = typeof body.port === 'number' ? body.port : undefined;

  if (mode === 'simulation') {
    const token = crypto.randomBytes(32).toString('base64url');
    const now = Date.now();
    const session: ServerSession = {
      token,
      host,
      username,
      protocol,
      mode: 'simulation',
      createdAt: now,
      lastAccessAt: now,
      sim: new RouterSimulationEngine(host),
    };
    sessions.set(token, session);
    res.json({
      token,
      host,
      username,
      protocol,
      mode: 'simulation',
      connectedAt: new Date(now).toISOString(),
    });
    return;
  }

  if (!isHostAllowed(host, ALLOWED_HOSTS_RAW)) {
    res.status(403).json({
      code: 'HOST_NOT_ALLOWED',
      error: `Alamat ${host} tidak berada dalam daftar izin server (${parseAllowedHosts(ALLOWED_HOSTS_RAW).join(', ')}). Perbarui variabel OPENWRT_ALLOWED_HOSTS untuk mengizinkan IP lain.`,
      suggestSimulation: true,
    });
    return;
  }

  const result = await openwrtLogin(host, protocol, port, username, password);
  if (!result.ok) {
    const status = result.code === 'UNREACHABLE' ? 502 : 401;
    res.status(status).json({
      code: result.code,
      error: result.message,
      suggestSimulation: result.code === 'UNREACHABLE',
    });
    return;
  }

  const token = crypto.randomBytes(32).toString('base64url');
  const now = Date.now();
  const session: ServerSession = {
    token,
    host,
    username,
    protocol,
    mode: 'live',
    createdAt: now,
    lastAccessAt: now,
    live: {
      host,
      protocol,
      port,
      ubusSession: result.ubusSession,
      trafficHistory: [],
      prevCounters: {},
    },
    usageStore: getOrCreateUsageStore(host),
  };
  sessions.set(token, session);

  res.json({
    token,
    host,
    username,
    protocol,
    mode: 'live',
    connectedAt: new Date(now).toISOString(),
  });
});

app.get('/api/auth/session', requireAuth, (req: AuthedRequest, res: Response) => {
  const session = req.routerSession!;
  res.json({
    token: session.token,
    host: session.host,
    username: session.username,
    protocol: session.protocol,
    mode: session.mode,
    connectedAt: new Date(session.createdAt).toISOString(),
  });
});

app.post('/api/auth/logout', requireAuth, async (req: AuthedRequest, res: Response) => {
  const session = req.routerSession!;
  sessions.delete(session.token);
  if (session.live) {
    await openwrtLogout(session.live);
  }
  res.json({ ok: true });
});

app.get('/api/router/snapshot', requireAuth, async (req: AuthedRequest, res: Response) => {
  const session = req.routerSession!;
  if (session.mode === 'simulation' && session.sim) {
    res.json(session.sim.getSnapshot());
    return;
  }
  if (!session.live) {
    res.status(500).json({ code: 'SESSION_CORRUPT', error: 'Konteks koneksi tidak tersedia.' });
    return;
  }
  try {
    const snapshot = await fetchOpenWrtSnapshot(session.live);
    if (session.usageStore) {
      session.usageStore.recordSnapshot(snapshot);
    }
    res.json(snapshot);
  } catch {
    res.status(502).json({
      code: 'ROUTER_UNREACHABLE',
      error: `Gagal mengambil data telemetri dari ${session.host}.`,
    });
  }
});

app.get('/api/router/usage', requireAuth, async (req: AuthedRequest, res: Response) => {
  const session = req.routerSession!;
  const granularityParam = req.query.granularity;
  const dimensionParam = req.query.dimension;
  const targetParam = typeof req.query.target === 'string' ? req.query.target.trim().slice(0, 64) : 'all';

  const granularity = isValidGranularity(granularityParam) ? granularityParam : 'daily';
  const dimension = isValidDimension(dimensionParam) ? dimensionParam : 'port';

  if (session.mode === 'simulation' && session.sim) {
    res.json(session.sim.getUsageReport(granularity, dimension, targetParam || 'all'));
    return;
  }

  const store = session.usageStore ?? getOrCreateUsageStore(session.host);
  if (session.live) {
    try {
      const snapshot = await fetchOpenWrtSnapshot(session.live);
      store.recordSnapshot(snapshot);
    } catch {
      // Return previously accumulated usage buckets if the router momentarily times out
    }
  }
  res.json(store.getReport(granularity, dimension, targetParam || 'all'));
});

app.post('/api/router/interfaces/:name/toggle', requireAuth, async (req: AuthedRequest, res: Response) => {
  const session = req.routerSession!;
  const name = String(req.params.name ?? '').trim();
  const desired = req.body?.status === 'down' ? 'down' : 'up';

  if (!/^[a-zA-Z0-9_-]{1,24}$/.test(name)) {
    res.status(400).json({ code: 'INVALID_INTERFACE', error: 'Nama antarmuka tidak valid.' });
    return;
  }

  if (session.mode === 'simulation' && session.sim) {
    const updated = session.sim.toggleInterface(name);
    if (!updated) {
      res.status(400).json({ code: 'LOCKED_INTERFACE', error: 'Antarmuka ini tidak dapat diubah statusnya.' });
      return;
    }
    res.json({ ok: true, interface: updated });
    return;
  }

  if (!session.live) {
    res.status(500).json({ code: 'SESSION_CORRUPT', error: 'Konteks koneksi tidak tersedia.' });
    return;
  }

  try {
    const ok = await toggleOpenWrtInterface(session.live, name, desired);
    if (!ok) {
      res.status(400).json({ code: 'ACTION_FAILED', error: 'Router menolak perubahan status antarmuka.' });
      return;
    }
    res.json({ ok: true });
  } catch {
    res.status(502).json({ code: 'ROUTER_UNREACHABLE', error: 'Gagal menghubungi router OpenWrt.' });
  }
});

app.post('/api/router/clients/:mac/disconnect', requireAuth, async (req: AuthedRequest, res: Response) => {
  const session = req.routerSession!;
  const mac = String(req.params.mac ?? '').trim();
  const ifaceName = typeof req.body?.interfaceName === 'string' ? req.body.interfaceName.trim() : '';

  if (!/^([0-9A-Fa-f]{2}:){5}[0-9A-Fa-f]{2}$/.test(mac)) {
    res.status(400).json({ code: 'INVALID_MAC', error: 'Alamat MAC tidak valid.' });
    return;
  }

  if (session.mode === 'simulation' && session.sim) {
    const removed = session.sim.disconnectClient(mac);
    if (!removed) {
      res.status(400).json({ code: 'CANNOT_DISCONNECT', error: 'Perangkat tidak ditemukan atau terhubung via LAN.' });
      return;
    }
    res.json({ ok: true, mac: removed.mac });
    return;
  }

  if (!session.live) {
    res.status(500).json({ code: 'SESSION_CORRUPT', error: 'Konteks koneksi tidak tersedia.' });
    return;
  }

  try {
    const ok = await disconnectOpenWrtClient(session.live, ifaceName, mac);
    if (!ok) {
      res.status(400).json({ code: 'ACTION_FAILED', error: 'Gagal memutuskan perangkat dari OpenWrt.' });
      return;
    }
    res.json({ ok: true, mac });
  } catch {
    res.status(502).json({ code: 'ROUTER_UNREACHABLE', error: 'Gagal menghubungi router OpenWrt.' });
  }
});

app.post('/api/router/reboot', requireAuth, async (req: AuthedRequest, res: Response) => {
  const session = req.routerSession!;
  if (session.mode === 'simulation' && session.sim) {
    session.sim.triggerReboot();
    res.json({ ok: true, mode: 'simulation' });
    return;
  }
  if (!session.live) {
    res.status(500).json({ code: 'SESSION_CORRUPT', error: 'Konteks koneksi tidak tersedia.' });
    return;
  }
  try {
    const ok = await rebootOpenWrtRouter(session.live);
    if (!ok) {
      res.status(400).json({ code: 'ACTION_FAILED', error: 'Perintah reboot ditolak oleh router.' });
      return;
    }
    res.json({ ok: true, mode: 'live' });
  } catch {
    res.status(502).json({ code: 'ROUTER_UNREACHABLE', error: 'Gagal mengirim perintah reboot.' });
  }
});

async function startServer(): Promise<void> {
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
        watch: null,
      },
      appType: 'spa',
    });
    // Vite 8 still emits hmrPort=24678 and calls transport.connect() inside
    // /@vite/client even when server.hmr and server.ws are false, which throws
    // "WebSocket closed without opened." behind reverse proxies.
    app.get('/@vite/client', async (_req, res, next) => {
      try {
        const result = await vite.transformRequest('/@vite/client');
        if (!result) {
          next();
          return;
        }
        const patched = result.code.replace(
          'transport.connect(createHMRHandler(handleMessage));',
          '/* HMR WebSocket disabled in middlewareMode */',
        );
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache');
        res.send(patched);
      } catch (err) {
        next(err);
      }
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) {
        next();
        return;
      }
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`WrtPulse server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
