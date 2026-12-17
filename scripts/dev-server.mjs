#!/usr/bin/env node
/**
 * Zero-dependency local hot-reloading dev server for CrimpForge frontend.
 * - Serves static files on http://localhost:8000 (override with PORT=...)
 * - Hot-swaps styles.css in-place without reloading the page
 * - Auto-reloads on HTML/JS changes (paired with local-dev IndexedDB shot restore)
 * - Injects the SSE client only at dev-server response time (zero prod footprint)
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = fs.realpathSync(path.resolve(__dirname, '..'));
const PORT = Number(process.env.PORT || 8000);
const HOST = process.env.HOST || '127.0.0.1';

const BLOCKED_TOP_LEVEL = new Set([
  'scripts',
  'tests',
  'docs',
  'node_modules',
  'mise.toml',
  'readme.md',
  'agents.md',
  'ledger.md',
  'package.json',
  'package-lock.json',
  '_headers',
  '_redirects',
]);

function isBlockedRelativeSegments(segments) {
  if (!segments.length) return true;
  if (segments.some((seg) => seg.startsWith('.'))) return true;
  if (BLOCKED_TOP_LEVEL.has(segments[0].toLowerCase())) return true;
  return false;
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
};

const DEV_RELOAD_SNIPPET = `
<script>
(() => {
  const es = new EventSource('/__dev_events');
  window.addEventListener('pagehide', () => es.close());
  es.addEventListener('css', () => {
    const bust = Date.now();
    document.querySelectorAll('link[rel="stylesheet"]').forEach((link) => {
      const url = new URL(link.href, window.location.origin);
      url.searchParams.set('v', String(bust));
      link.href = url.pathname + url.search;
    });
  });
  es.addEventListener('reload', () => {
    es.close();
    window.location.reload();
  });
})();
</script>
`;

const sseClients = new Set();
const watchers = [];

function broadcast(eventName, payload = '') {
  const msg = `event: ${eventName}\ndata: ${payload}\n\n`;
  for (const res of Array.from(sseClients)) {
    if (res.destroyed || res.writableEnded) {
      sseClients.delete(res);
      continue;
    }
    res.write(msg);
  }
}

let debounceTimer = null;
let pendingEvent = null;

function isIgnoredWatchPath(rel) {
  const parts = rel.split('/').filter(Boolean);
  if (isBlockedRelativeSegments(parts)) return true;
  if (rel.endsWith('.swp') || rel.endsWith('~') || rel.endsWith('.tmp')) return true;
  return false;
}

function scheduleBroadcast(filename) {
  if (!filename) return;
  const rel = String(filename).replaceAll('\\', '/');
  if (isIgnoredWatchPath(rel)) return;

  const nextEvent = rel.endsWith('.css') ? 'css' : 'reload';
  // Escalate css -> reload if both changed within the debounce window
  pendingEvent = pendingEvent === 'reload' ? 'reload' : nextEvent;

  clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => {
    const ev = pendingEvent;
    pendingEvent = null;
    if (ev) {
      console.log(`[dev-server] ${rel} changed -> ${ev}`);
      broadcast(ev, rel);
    }
  }, 80);
}

try {
  watchers.push(
    fs.watch(ROOT_DIR, { recursive: true }, (_eventType, filename) => {
      scheduleBroadcast(filename);
    }),
  );
} catch (err) {
  console.warn('[dev-server] recursive fs.watch unavailable; watching top-level + src:', err.message);
  for (const dir of [
    ROOT_DIR,
    path.join(ROOT_DIR, 'src'),
    path.join(ROOT_DIR, 'src', 'cv'),
    path.join(ROOT_DIR, 'src', 'ui'),
  ]) {
    if (fs.existsSync(dir)) {
      watchers.push(fs.watch(dir, (_eventType, filename) => scheduleBroadcast(filename)));
    }
  }
}

function resolveFilePath(urlPath) {
  let decoded;
  try {
    decoded = decodeURIComponent(urlPath);
  } catch {
    return null;
  }
  if (decoded.includes('\0')) return null;

  if (decoded === '/' || decoded === '') decoded = '/index.html';
  if (decoded === '/atlas' || decoded === '/atlas/') decoded = '/atlas.html';
  if (decoded === '/scan' || decoded === '/scan/') decoded = '/scan.html';
  if (decoded === '/order' || decoded === '/order/') decoded = '/order.html';
  if (decoded === '/inserts' || decoded === '/inserts/') decoded = '/inserts.html';
  if (decoded === '/terms' || decoded === '/terms/') decoded = '/terms.html';
  if (decoded === '/privacy' || decoded === '/privacy/') decoded = '/privacy.html';

  const normalized = path.posix.normalize(decoded);
  const segments = normalized.split('/').filter(Boolean);
  if (isBlockedRelativeSegments(segments)) return null;

  const resolved = path.resolve(ROOT_DIR, ...segments);
  if (!resolved.startsWith(ROOT_DIR + path.sep) && resolved !== ROOT_DIR) {
    return null;
  }
  return resolved;
}

const server = http.createServer((req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8', Allow: 'GET, HEAD' });
    res.end('Method Not Allowed');
    return;
  }

  let parsed;
  try {
    parsed = new URL(req.url || '/', 'http://localhost');
  } catch {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Bad Request');
    return;
  }

  if (parsed.pathname === '/__dev_events') {
    if (req.method === 'HEAD') {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-store',
      });
      res.end();
      return;
    }
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-store',
      Connection: 'keep-alive',
    });
    res.write(': connected\n\n');
    sseClients.add(res);
    const cleanup = () => sseClients.delete(res);
    req.on('close', cleanup);
    res.on('close', cleanup);
    res.on('error', cleanup);
    return;
  }

  if (parsed.pathname === '/measure') {
    res.writeHead(301, { Location: '/scan' });
    res.end();
    return;
  }

  const filePath = resolveFilePath(parsed.pathname);
  if (!filePath) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
    return;
  }

  fs.realpath(filePath, (rpErr, realPath) => {
    const relSegments = rpErr ? [] : path.relative(ROOT_DIR, realPath).split(path.sep).filter(Boolean);
    if (
      rpErr ||
      (!realPath.startsWith(ROOT_DIR + path.sep) && realPath !== ROOT_DIR) ||
      isBlockedRelativeSegments(relSegments)
    ) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
      return;
    }

    fs.stat(realPath, (statErr, stats) => {
      if (statErr || !stats.isFile()) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not Found');
        return;
      }

      const ext = path.extname(realPath).toLowerCase();
      const contentType = MIME_TYPES[ext] || 'application/octet-stream';

      if (ext === '.html') {
        fs.readFile(realPath, 'utf8', (readErr, html) => {
          if (readErr) {
            if (!res.headersSent) {
              res.writeHead(readErr.code === 'ENOENT' ? 404 : 500, { 'Content-Type': 'text/plain; charset=utf-8' });
            }
            res.end(readErr.code === 'ENOENT' ? 'Not Found' : 'Internal Server Error');
            return;
          }
          const injected = html.includes('</body>')
            ? html.replace('</body>', `${DEV_RELOAD_SNIPPET}</body>`)
            : html + DEV_RELOAD_SNIPPET;

          res.writeHead(200, {
            'Content-Type': contentType,
            'Cache-Control': 'no-store',
          });
          res.end(req.method === 'HEAD' ? undefined : injected);
        });
        return;
      }

      if (req.method === 'HEAD') {
        res.writeHead(200, {
          'Content-Type': contentType,
          'Content-Length': stats.size,
          'Cache-Control': 'no-store',
        });
        res.end();
        return;
      }

      const stream = fs.createReadStream(realPath);
      stream.on('open', () => {
        res.writeHead(200, {
          'Content-Type': contentType,
          'Cache-Control': 'no-store',
        });
        stream.pipe(res);
      });
      stream.on('error', (err) => {
        if (!res.headersSent) {
          res.writeHead(err.code === 'ENOENT' ? 404 : 500, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end(err.code === 'ENOENT' ? 'Not Found' : 'Internal Server Error');
        } else {
          res.destroy();
        }
      });
      res.on('close', () => {
        if (!stream.destroyed) stream.destroy();
      });
    });
  });
});

function shutdown() {
  clearTimeout(debounceTimer);
  for (const w of watchers) {
    try {
      w.close();
    } catch {
      // Ignore close errors
    }
  }
  for (const res of Array.from(sseClients)) {
    try {
      res.end();
    } catch {
      // Ignore end errors
    }
  }
  sseClients.clear();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 500).unref();
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

server.listen(PORT, HOST, () => {
  console.log(`CrimpForge dev server listening on http://localhost:${PORT}`);
  console.log('Watching styles.css (hot-swap) and HTML/JS (auto-reload with local shot restore)');
});
