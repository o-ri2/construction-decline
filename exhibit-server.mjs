/**
 * 전시용 정적 서버.
 * html/js/css 가 저장되면 접속 중인 화면을 바로 새로고침한다.
 * .tools/cloudflared.exe 가 있으면 공개 주소도 함께 연다.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const PORT = Number(process.env.PORT || 5500);
const ROOT = path.dirname(fileURLToPath(import.meta.url));
const BLOCKED = new Set(['.venv', 'node_modules', '.git', '.tools']);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.mp4': 'video/mp4',
};

const clients = new Set();
let version = String(Date.now());
let reloadTimer = null;

function bump(reason) {
  version = String(Date.now());
  console.log(`[새로고침] ${reason}`);
  const payload = `data: reload\n\n`;
  for (const res of clients) {
    res.write(payload);
  }
}

function scheduleBump(reason) {
  clearTimeout(reloadTimer);
  reloadTimer = setTimeout(() => bump(reason), 280);
}

function shouldWatch(filename) {
  if (!filename) return false;
  const norm = filename.replaceAll('\\', '/');
  const parts = norm.split('/');
  if (parts.some((part) => BLOCKED.has(part) || part.startsWith('.'))) return false;
  return /\.(html|js|mjs|css)$/i.test(norm);
}

fs.watch(ROOT, { recursive: true }, (_event, filename) => {
  if (!shouldWatch(filename)) return;
  scheduleBump(String(filename).replaceAll('\\', '/'));
});

function lanUrls() {
  const urls = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const net of list || []) {
      if (net.family === 'IPv4' && !net.internal) {
        urls.push(`http://${net.address}:${PORT}`);
      }
    }
  }
  return urls;
}

function resolveFile(urlPath) {
  const pathname = decodeURIComponent(urlPath.split('?')[0]);
  const rel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  const full = path.resolve(ROOT, rel);
  const root = path.resolve(ROOT);
  if (full !== root && !full.startsWith(root + path.sep)) return null;
  const top = path.relative(root, full).split(path.sep)[0];
  if (!top || BLOCKED.has(top) || top.startsWith('.')) return null;
  return full;
}

function send(res, status, body, headers = {}) {
  res.writeHead(status, headers);
  res.end(body);
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url || '/', `http://127.0.0.1:${PORT}`);

  if (url.pathname === '/__version') {
    send(res, 200, version, {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'no-store',
    });
    return;
  }

  if (url.pathname === '/__reload') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-store, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.write(`data: hello\n\n`);
    clients.add(res);
    const beat = setInterval(() => res.write(`: ping\n\n`), 5000);
    req.on('close', () => {
      clearInterval(beat);
      clients.delete(res);
    });
    return;
  }

  const file = resolveFile(url.pathname);
  if (!file) {
    send(res, 403, 'forbidden');
    return;
  }

  fs.stat(file, (err, stat) => {
    if (err || !stat.isFile()) {
      send(res, 404, 'not found');
      return;
    }
    const ext = path.extname(file).toLowerCase();
    const type = MIME[ext] || 'application/octet-stream';
    const live = ext === '.html' || ext === '.js' || ext === '.mjs' || ext === '.css';
    res.writeHead(200, {
      'Content-Type': type,
      'Content-Length': stat.size,
      'Cache-Control': live ? 'no-store' : 'public, max-age=300',
    });
    fs.createReadStream(file).pipe(res);
  });
});

function startTunnel() {
  const exe = path.join(ROOT, '.tools', 'cloudflared.exe');
  if (!fs.existsSync(exe)) {
    console.log('[공개 주소] .tools/cloudflared.exe 가 없어 이 PC와 같은 네트워크에서만 열립니다.');
    return null;
  }

  const child = spawn(
    exe,
    ['tunnel', '--url', `http://127.0.0.1:${PORT}`, '--no-autoupdate'],
    { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }
  );

  let announced = false;
  const onData = (buf) => {
    const text = buf.toString();
    const match = text.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/);
    if (match && !announced) {
      announced = true;
      console.log(`[공개 주소] ${match[0]}`);
      return;
    }
    for (const line of text.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('202')) continue;
      if (/INF |Thank you|terms of|pre-created/i.test(trimmed)) continue;
      console.log(`[공개 주소] ${trimmed}`);
    }
  };
  child.stdout.on('data', onData);
  child.stderr.on('data', onData);
  child.on('exit', (code) => {
    if (!announced) {
      console.log('[공개 주소] 외부 터널은 지금 열리지 않았습니다. 전시 화면은 아래 주소로 여세요.');
      console.log(`[공개 주소] http://127.0.0.1:${PORT}`);
    } else if (code) {
      console.log(`[공개 주소] 터널이 종료되었습니다 (${code})`);
    }
  });
  return child;
}

server.listen(PORT, '0.0.0.0', () => {
  console.log(`[전시 서버] http://127.0.0.1:${PORT}`);
  for (const url of lanUrls()) console.log(`[같은 네트워크] ${url}`);
  console.log('[반영] html, js, css 를 저장하면 열려 있는 화면이 바로 새로고침됩니다.');
});

const tunnel = startTunnel();

function shutdown() {
  if (tunnel && !tunnel.killed) tunnel.kill();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 500);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
