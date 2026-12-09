import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { closeDatabase, getDatabaseContext } from './src/server/database/connection';
import { errorMiddleware } from './src/server/middleware/error.middleware';
import { StoreRepository } from './src/server/repositories/store.repository';
import { createApiRouter } from './src/server/routes';
import { BackupScheduler, BackupService } from './src/server/services/backup.service';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer(): Promise<void> {
  const app = express();
  const port = Number(process.env.PORT || 3000);
  const isProd = process.env.NODE_ENV === 'production';
  const isDesktop = process.env.MARKET_PRO_DESKTOP === '1';

  // Bind strictly to loopback (127.0.0.1) in desktop, Windows, and production deployments
  // so the local SQLite API is never exposed to the store's LAN/Wi-Fi.
  const bindHost =
    process.env.MARKET_PRO_BIND_HOST?.trim() ||
    (isDesktop || isProd || process.platform === 'win32' ? '127.0.0.1' : '0.0.0.0');

  app.disable('x-powered-by');

  // Security headers (preserve preview iframe compatibility by avoiding X-Frame-Options)
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Permissions-Policy', 'geolocation=(), camera=(), microphone=(), payment=()');

    // In loopback desktop mode, block DNS-rebinding requests whose Host header is not localhost/127.0.0.1
    if (isDesktop || bindHost === '127.0.0.1') {
      const hostHeader = (req.headers.host || '').toLowerCase();
      if (
        hostHeader &&
        !hostHeader.startsWith('127.0.0.1:') &&
        !hostHeader.startsWith('localhost:') &&
        hostHeader !== '127.0.0.1' &&
        hostHeader !== 'localhost'
      ) {
        res.status(403).json({
          error: 'غير مصرح بالوصول من مضيف خارجي في الوضع المحلي.',
          code: 'FORBIDDEN_HOST',
        });
        return;
      }
    }
    next();
  });

  app.use(express.json({ limit: '40mb' }));

  // Initialize local SQLite database, run migrations (with pre-migration verified backup on upgrades),
  // seed structural defaults, and verify SQLite integrity.
  const dbContext = getDatabaseContext();

  // Start offline background scheduled backup runner
  const backupService = new BackupService(
    dbContext.adapter,
    dbContext.paths,
    dbContext.schemaVersion
  );
  const backupScheduler = new BackupScheduler(
    dbContext.adapter,
    backupService,
    new StoreRepository(dbContext.adapter)
  );
  backupScheduler.start(60_000);

  // Mount API routes strictly under /api
  app.use('/api', createApiRouter(dbContext));

  // Structured API 404 handler
  app.use('/api', (_req, res) => {
    res.status(404).json({
      error: 'نقطة الاتصال المطلوبة غير موجودة.',
      code: 'NOT_FOUND',
    });
  });

  // Centralized error handling middleware
  app.use(errorMiddleware);

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(
      process.env.MARKET_PRO_DIST_DIR || path.resolve(__dirname, 'dist')
    );
    app.use(express.static(distDir, { index: false }));
    app.get('*', (_req, res) => {
      const indexPath = path.resolve(distDir, 'index.html');
      if (fs.existsSync(indexPath)) {
        res.sendFile(indexPath);
      } else {
        res.status(503).send('التطبيق غير مبني بعد. يرجى تشغيل npm run build.');
      }
    });
  }

  const server = app.listen(port, bindHost, () => {
    const displayHost = bindHost === '0.0.0.0' ? 'localhost' : bindHost;
    console.log(
      `[MarketPro] Local server listening on http://${displayHost}:${port} (bind=${bindHost}, SQLite driver=${dbContext.adapter.driverName}, schema v${dbContext.schemaVersion})`
    );
  });

  let shuttingDown = false;
  const gracefulShutdown = () => {
    if (shuttingDown) return;
    shuttingDown = true;
    backupScheduler.stop();
    const forceExitTimer = setTimeout(() => {
      try {
        closeDatabase();
      } finally {
        process.exit(0);
      }
    }, 3500);
    forceExitTimer.unref();

    server.close(() => {
      clearTimeout(forceExitTimer);
      try {
        dbContext.adapter.exec('PRAGMA wal_checkpoint(TRUNCATE);');
      } catch {
        // Ignore checkpoint errors if already closed
      }
      closeDatabase();
      process.exit(0);
    });
  };

  process.on('SIGINT', gracefulShutdown);
  process.on('SIGTERM', gracefulShutdown);
}

startServer().catch((error) => {
  console.error(
    '[MarketPro] Failed to start server:',
    error instanceof Error ? error.message : 'Unknown startup error'
  );
  process.exit(1);
});
