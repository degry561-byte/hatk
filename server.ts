import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { apiRouter } from './src/routes/api.ts';
import { realtimeHub } from './src/routes/realtime.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function decodePathSafely(rawPath: string): string | null {
  let current = rawPath;
  for (let i = 0; i < 4; i++) {
    try {
      const next = decodeURIComponent(current);
      if (next === current) break;
      current = next;
    } catch {
      return null;
    }
  }
  return current;
}

const SENSITIVE_EXACT_FILES = new Set([
  '/package.json',
  '/package-lock.json',
  '/tsconfig.json',
  '/firebase-applet-config.json',
  '/capacitor.config.json',
  '/server.ts',
  '/.env',
  '/.env.example',
]);

async function startServer() {
  const app = express();
  const port = Number(process.env.PORT || 3000);

  app.use(express.json({ limit: '12mb' }));
  app.use(express.urlencoded({ extended: true, limit: '12mb' }));

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(self), microphone=(self), geolocation=()');
    next();
  });

  // Strict HTTP guard against direct/encoded/traversal access to storage, backups, and config files
  app.use((req, res, next) => {
    const rawPath = (req.originalUrl || req.url || '').split('?')[0];
    const decoded = decodePathSafely(rawPath);
    if (decoded === null) {
      return res.status(400).json({ error: 'Malformed request path' });
    }

    if (
      rawPath.includes('\0') ||
      decoded.includes('\0') ||
      rawPath.includes('\\') ||
      decoded.includes('\\') ||
      /(^|\/)\.\.(\/|$)/.test(rawPath) ||
      /(^|\/)\.\.(\/|$)/.test(decoded)
    ) {
      return res.status(403).json({ error: 'Forbidden' });
    }

    const normalized = path.posix.normalize(decoded.replace(/\\/g, '/')).toLowerCase();
    const isBlockedPrefix =
      normalized === '/data' ||
      normalized.startsWith('/data/') ||
      normalized === '/backups' ||
      normalized.startsWith('/backups/') ||
      normalized === '/drizzle' ||
      normalized.startsWith('/drizzle/') ||
      normalized === '/src/storage' ||
      normalized.startsWith('/src/storage/') ||
      normalized === '/.git' ||
      normalized.startsWith('/.git/') ||
      normalized.startsWith('/.env') ||
      normalized.includes('/data/') ||
      normalized.endsWith('/data') ||
      normalized.includes('/backups/') ||
      normalized.endsWith('/backups');

    if (isBlockedPrefix || SENSITIVE_EXACT_FILES.has(normalized)) {
      return res.status(403).json({ error: 'Forbidden' });
    }

    next();
  });

  app.use('/api', (req, res, next) => {
    const origin = req.headers.origin;
    if (
      origin === 'https://localhost' ||
      origin === 'http://localhost' ||
      origin === 'capacitor://localhost' ||
      origin === 'http://127.0.0.1' ||
      origin === 'https://hatk-studio.ai.studio'
    ) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader(
        'Access-Control-Allow-Headers',
        'Authorization, Content-Type, Accept, Cache-Control, Pragma, X-Requested-With'
      );
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.use('/api', apiRouter);

  // Serve uploaded media safely in BOTH dev and production with anti-execution headers
  const uploadsPath = path.resolve(__dirname, 'public', 'uploads');
  app.use(
    '/uploads',
    (req: express.Request, res: express.Response, next: express.NextFunction) => {
      const origin = req.headers.origin;
      if (
        origin === 'https://localhost' ||
        origin === 'http://localhost' ||
        origin === 'capacitor://localhost' ||
        origin === 'https://hatk-studio.ai.studio'
      ) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        return res.status(405).json({ error: 'Method not allowed' });
      }
      const ext = path.extname(req.path || '').toLowerCase();
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      if (ext === '.apk') {
        res.setHeader('Content-Type', 'application/vnd.android.package-archive');
        res.setHeader('Content-Disposition', 'attachment; filename="HATK.apk"');
      } else {
        res.setHeader(
          'Content-Disposition',
          ext === '.pdf' ? 'attachment' : 'inline'
        );
      }
      next();
    },
    express.static(uploadsPath, {
      dotfiles: 'deny',
      index: false,
      fallthrough: false,
    }),
    (
      _err: any,
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction
    ) => {
      res.status(404).json({ error: 'File not found' });
    }
  );

  // Serve HATK Android APK releases from public/downloads in BOTH dev and production
  const downloadsPath = path.resolve(__dirname, 'public', 'downloads');
  app.use(
    '/downloads',
    (req: express.Request, res: express.Response, next: express.NextFunction) => {
      const origin = req.headers.origin;
      if (
        origin === 'https://localhost' ||
        origin === 'http://localhost' ||
        origin === 'capacitor://localhost' ||
        origin === 'https://hatk-studio.ai.studio'
      ) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        return res.status(405).json({ error: 'Method not allowed' });
      }
      const ext = path.extname(req.path || '').toLowerCase();
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'no-cache');
      if (ext === '.apk') {
        res.setHeader('Content-Type', 'application/vnd.android.package-archive');
        res.setHeader('Content-Disposition', 'attachment; filename="HATK.apk"');
      }
      next();
    },
    express.static(downloadsPath, {
      dotfiles: 'deny',
      index: false,
      fallthrough: false,
    }),
    (
      _err: any,
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction
    ) => {
      res.status(404).json({ error: 'APK file not found' });
    }
  );

  const server = http.createServer(app);
  realtimeHub.attach(server);

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
        allowedHosts: true,
      },
      appType: 'spa',
    });
    app.get('/@vite/client', async (_req, res, next) => {
      try {
        const result = await vite.transformRequest('/@vite/client');
        if (!result?.code) {
          next();
          return;
        }
        const patched = result.code
          .replace(
            'throw new SendBeforeConnectError("send was called before connect")',
            'return'
          )
          .replace(
            'ws.send(JSON.stringify(data));',
            'if (ws && ws.readyState === ws.OPEN) ws.send(JSON.stringify(data));'
          )
          .replace(
            'transport.connect(createHMRHandler(handleMessage));',
            '/* HMR disabled in dev preview environment */'
          );
        res.setHeader('Content-Type', 'application/javascript');
        res.setHeader('Cache-Control', 'no-store');
        res.send(patched);
      } catch (err) {
        next(err);
      }
    });
    app.get('/@vite-plugin-pwa/pwa-entry-point-loaded', (_req, res) => {
      res.setHeader('Content-Type', 'application/javascript');
      res.setHeader('Cache-Control', 'no-store');
      res.send(`export default function registerDevSW() {
  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
    navigator.serviceWorker.getRegistrations().then((regs) => {
      regs.forEach((r) => r.unregister());
    }).catch(() => {});
  }
}
`);
    });
    app.get(['/dev-sw.js', '/sw.js'], (_req, res) => {
      res.setHeader('Content-Type', 'application/javascript');
      res.setHeader('Cache-Control', 'no-store');
      res.send(`self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.map((k) => caches.delete(k)));
    await self.registration.unregister();
  })());
});
`);
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath, { dotfiles: 'deny' }));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  server.listen(port, '0.0.0.0', () => {
    console.log(`HATK platform server listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
