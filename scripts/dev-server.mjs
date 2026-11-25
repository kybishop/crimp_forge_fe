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
const ROOT_DIR = path.resolve(__dirname, '..');
const PORT = Number(process.env.PORT || 8000);
const HOST = process.env.HOST || '127.0.0.1';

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
};

const DEV_RELOAD_SNIPPET = `
<script>
(() => {
  const es = new EventSource('/__dev_events');
  es.addEventListener('css', () => {
    const bust = Date.now();
    document.querySelectorAll('link[rel="stylesheet"]').forEach((link) => {
      const url = new URL(link.href, window.location.origin);
      url.searchParams.set('v', String(bust));
      link.href = url.pathname + url.search;
    });
  });
  es.addEventListener('reload', () => {
    window.location.reload();
  });
})();
</script>
`;

const sseClients = new Set();

function broadcast(eventName, payload = '') {
  const msg = `event: ${eventName}\ndata: ${payload}\n\n`;
  for (const res of sseClients) {
    try {
      res.write(msg);
    } catch {
      sseClients.delete(res);
    }
  }
}

let debounceTimer = null;
let pendingEvent = null;

function scheduleBroadcast(filename) {
  if (!filename) return;
  const rel = filename.replaceAll('\\', '/');
  if (
    rel.startsWith('.git/') ||
    rel.startsWith('tests/') ||
    rel.startsWith('scripts/') ||
    rel.endsWith('.swp') ||
    rel.endsWith('~')
  ) {
    return;
  }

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
  fs.watch(ROOT_DIR, { recursive: true }, (_eventType, filename) => {
    scheduleBroadcast(filename);
  });
} catch (err) {
  console.warn('[dev-server] recursive fs.watch unavailable; watching top-level + src:', err.message);
  for (const dir of [ROOT_DIR, path.join(ROOT_DIR, 'src'), path.join(ROOT_DIR, 'src', 'cv'), path.join(ROOT_DIR, 'src', 'ui')]) {
    if (fs.existsSync(dir)) {
      fs.watch(dir, (_eventType, filename) => scheduleBroadcast(filename));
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

  if (decoded === '/' || decoded === '') decoded = '/index.html';
  if (decoded === '/order') decoded = '/order.html';

  const resolved = path.resolve(ROOT_DIR, '.' + decoded);
  if (!resolved.startsWith(ROOT_DIR + path.sep) && resolved !== ROOT_DIR) {
    return null;
  }
  return resolved;
}

const server = http.createServer((req, res) => {
  const parsed = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);

  if (parsed.pathname === '/__dev_events') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-store',
      Connection: 'keep-alive',
    });
    res.write(': connected\n\n');
    sseClients.add(res);
    req.on('close', () => sseClients.delete(res));
    return;
  }

  if (parsed.pathname === '/measure') {
    res.writeHead(301, { Location: '/' });
    res.end();
    return;
  }

  const filePath = resolveFilePath(parsed.pathname);
  if (!filePath) {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Bad Request');
    return;
  }

  fs.stat(filePath, (statErr, stats) => {
    if (statErr || !stats.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
      return;
    }

    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';

    if (ext === '.html') {
      fs.readFile(filePath, 'utf8', (readErr, html) => {
        if (readErr) {
          res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('Internal Server Error');
          return;
        }
        const injected = html.includes('</body>')
          ? html.replace('</body>', `${DEV_RELOAD_SNIPPET}</body>`)
          : html + DEV_RELOAD_SNIPPET;

        res.writeHead(200, {
          'Content-Type': contentType,
          'Cache-Control': 'no-store',
        });
        res.end(injected);
      });
      return;
    }

    res.writeHead(200, {
      'Content-Type': contentType,
      'Cache-Control': 'no-store',
    });
    fs.createReadStream(filePath).pipe(res);
  });
});

server.listen(PORT, HOST, () => {
  console.log(`CrimpForge dev server listening on http://localhost:${PORT}`);
  console.log('Watching styles.css (hot-swap) and HTML/JS (auto-reload with local shot restore)');
});
