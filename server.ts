import 'dotenv/config';
import express from 'express';
import type { ViteDevServer } from 'vite';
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

export interface StartServerOptions {
  /** Electron owns its lifecycle; CLI/dev execution installs signal handlers by default. */
  installProcessSignalHandlers?: boolean;
}

export interface LocalServerRuntime {
  host: string;
  port: number;
  url: string;
  close: () => Promise<void>;
}

export async function startServer(
  options: StartServerOptions = {}
): Promise<LocalServerRuntime> {
  const app = express();
  const port = Number(process.env.PORT || 3000);
  const isProd = process.env.NODE_ENV === 'production';
  const isDesktop = process.env.MARKET_PRO_DESKTOP === '1';

  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error('PORT must be an integer between 0 and 65535.');
  }

  // Windows, Electron, and production deployments must always remain loopback-only.
  // An environment override must never expose the local SQLite API to LAN/Wi-Fi.
  const forceLoopback = isDesktop || isProd || process.platform === 'win32';
  const configuredHost = process.env.MARKET_PRO_BIND_HOST?.trim();
  const bindHost = forceLoopback ? '127.0.0.1' : configuredHost || '0.0.0.0';

  app.disable('x-powered-by');

  // Security headers and DNS-rebinding protection for local mode.
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Permissions-Policy', 'geolocation=(), camera=(), microphone=(), payment=()');

    if (forceLoopback || bindHost === '127.0.0.1') {
      const hostHeader = (req.headers.host || '').toLowerCase();
      const isAllowedHost =
        !hostHeader ||
        hostHeader === '127.0.0.1' ||
        hostHeader.startsWith('127.0.0.1:') ||
        hostHeader === 'localhost' ||
        hostHeader.startsWith('localhost:');

      if (!isAllowedHost) {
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

  // Initialize SQLite, run safe migrations, seed defaults, and verify integrity.
  const dbContext = getDatabaseContext();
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

  let server: ReturnType<typeof app.listen> | null = null;
  let viteServer: ViteDevServer | null = null;

  try {
    app.use('/api', createApiRouter(dbContext));

    app.use('/api', (_req, res) => {
      res.status(404).json({
        error: 'نقطة الاتصال المطلوبة غير موجودة.',
        code: 'NOT_FOUND',
      });
    });

    app.use(errorMiddleware);

    if (!isProd) {
      const { createServer: createViteServer } = await import('vite');
      viteServer = await createViteServer({
        server: { middlewareMode: true },
        appType: 'spa',
      });
      app.use(viteServer.middlewares);
    } else {
      // The source entry lives in the repository root, while the bundled
      // production entry lives one directory below it in dist-server/.
      const defaultDistDir =
        path.basename(__dirname).toLowerCase() === 'dist-server'
          ? path.resolve(__dirname, '..', 'dist')
          : path.resolve(__dirname, 'dist');
      const distDir = path.resolve(process.env.MARKET_PRO_DIST_DIR || defaultDistDir);
      const indexPath = path.resolve(distDir, 'index.html');

      if (!fs.existsSync(indexPath)) {
        throw new Error(
          'ملفات الواجهة غير موجودة. نفّذ npm run build قبل تشغيل خادم الإنتاج.'
        );
      }

      app.use(express.static(distDir, { index: false }));
      app.get('*', (_req, res) => {
        res.sendFile(indexPath);
      });
    }

    server = app.listen(port, bindHost);

    await new Promise<void>((resolve, reject) => {
      const onListening = () => {
        server?.off('error', onError);
        resolve();
      };
      const onError = (error: Error) => {
        server?.off('listening', onListening);
        reject(error);
      };

      server?.once('listening', onListening);
      server?.once('error', onError);
    });
  } catch (error) {
    backupScheduler.stop();
    if (viteServer) {
      await viteServer.close().catch(() => undefined);
    }
    closeDatabase();
    throw error;
  }

  let closePromise: Promise<void> | null = null;

  const close = (): Promise<void> => {
    if (closePromise) return closePromise;

    backupScheduler.stop();
    closePromise = (async () => {
      let shutdownError: Error | null = null;

      if (server) {
        await new Promise<void>((resolve) => {
          server!.close((error?: Error) => {
            if (error) shutdownError = error;
            resolve();
          });
        });
      }

      if (viteServer) {
        try {
          await viteServer.close();
        } catch (error) {
          if (!shutdownError) {
            shutdownError = error instanceof Error ? error : new Error(String(error));
          }
        }
      }

      try {
        dbContext.adapter.exec('PRAGMA wal_checkpoint(TRUNCATE);');
      } catch (error) {
        if (!shutdownError) {
          shutdownError = error instanceof Error ? error : new Error(String(error));
        }
      }

      try {
        closeDatabase();
      } catch (error) {
        if (!shutdownError) {
          shutdownError = error instanceof Error ? error : new Error(String(error));
        }
      }

      if (shutdownError) throw shutdownError;
    })();

    return closePromise;
  };

  const address = server!.address();
  const actualPort = address && typeof address === 'object' ? address.port : port;
  const displayHost = bindHost === '0.0.0.0' ? 'localhost' : bindHost;
  const url = 'http://' + displayHost + ':' + actualPort;

  console.log(
    '[MarketPro] Local server listening on ' +
      url +
      ' (bind=' +
      bindHost +
      ', SQLite driver=' +
      dbContext.adapter.driverName +
      ', schema v' +
      dbContext.schemaVersion +
      ')'
  );

  if (options.installProcessSignalHandlers !== false) {
    let signalShutdownStarted = false;

    const gracefulShutdown = (signal: string) => {
      if (signalShutdownStarted) return;
      signalShutdownStarted = true;
      console.log('[MarketPro] Received ' + signal + '; closing local server safely.');

      void close()
        .then(() => process.exit(0))
        .catch((error) => {
          console.error(
            '[MarketPro] Shutdown error:',
            error instanceof Error ? error.message : 'Unknown error'
          );
          process.exit(1);
        });
    };

    process.once('SIGINT', () => gracefulShutdown('SIGINT'));
    process.once('SIGTERM', () => gracefulShutdown('SIGTERM'));
  }

  return {
    host: bindHost,
    port: actualPort,
    url,
    close,
  };
}

// Direct execution is used by npm run dev and npm start.
// When imported by Electron, the caller controls startup and graceful shutdown.
const invokedEntry = process.argv[1] ? path.resolve(process.argv[1]) : '';
if (invokedEntry && invokedEntry === path.resolve(__filename)) {
  startServer().catch((error) => {
    console.error(
      '[MarketPro] Failed to start server:',
      error instanceof Error ? error.message : 'Unknown error'
    );
    process.exit(1);
  });
}
