import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const projectRoot = process.cwd();
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'market-pro-server-smoke-'));
let runtime = null;

try {
  // Mirror the production desktop environment while keeping all test data disposable.
  process.env.NODE_ENV = 'production';
  process.env.MARKET_PRO_DESKTOP = '1';
  process.env.MARKET_PRO_BIND_HOST = '127.0.0.1';
  process.env.MARKET_PRO_DB_DRIVER = 'node-sqlite';
  process.env.MARKET_PRO_DATA_DIR = dataDir;
  process.env.MARKET_PRO_DIST_DIR = path.join(projectRoot, 'dist');
  process.env.PORT = '0';

  const bundlePath = path.join(projectRoot, 'dist-server', 'server.mjs');
  assert.ok(fs.existsSync(bundlePath), 'Bundled backend file is missing.');

  const serverModule = await import(pathToFileURL(bundlePath).href);
  assert.equal(typeof serverModule.startServer, 'function');

  runtime = await serverModule.startServer({
    installProcessSignalHandlers: false,
  });

  assert.equal(runtime.host, '127.0.0.1');
  assert.ok(runtime.port > 0 && runtime.port <= 65535);
  assert.match(runtime.url, /^http:\/\/127\.0\.0\.1:\d+$/);

  const homeResponse = await fetch(runtime.url);
  assert.equal(homeResponse.status, 200, 'Local application home page did not respond.');
  assert.match(homeResponse.headers.get('content-type') || '', /text\/html/i);
  const html = await homeResponse.text();
  assert.ok(/<html[\s>]/i.test(html), 'The production HTML document is empty or invalid.');

  // A Host-header override must not reach local API or static routes.
  const blockedResponse = await new Promise((resolve, reject) => {
    const request = http.get(
      runtime.url,
      { headers: { Host: 'example.invalid' } },
      (response) => {
        let body = '';
        response.setEncoding('utf8');
        response.on('data', (chunk) => {
          body += chunk;
        });
        response.on('end', () => {
          resolve({ statusCode: response.statusCode, body });
        });
      }
    );
    request.on('error', reject);
  });
  assert.equal(blockedResponse.statusCode, 403, 'External Host header was not rejected.');
  assert.equal(JSON.parse(blockedResponse.body).code, 'FORBIDDEN_HOST');

  console.log('[MarketPro] Production server bundle smoke test passed.');
  console.log('[MarketPro] Verified loopback binding, SQLite startup, static UI, and Host-header guard.');
} catch (error) {
  console.error(
    '[MarketPro] Production server bundle smoke test failed:',
    error instanceof Error ? error.stack || error.message : error
  );
  process.exitCode = 1;
} finally {
  if (runtime) {
    await runtime.close();
  }
  fs.rmSync(dataDir, { recursive: true, force: true });
}
