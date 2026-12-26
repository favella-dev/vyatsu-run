#!/usr/bin/env node
// Крошечный статический сервер без зависимостей — чтобы запустить игру локально.
//
//   node scripts/serve.mjs            → http://127.0.0.1:5173
//   node scripts/serve.mjs 8080       → http://127.0.0.1:8080
//   node scripts/serve.mjs 8080 0.0.0.0  (доступ из локальной сети / для теста с телефона)
//
// Это только инструмент для разработки. Для продакшена подойдёт любой статический хостинг
// (GitHub Pages, VK Cloud Object Storage, Yandex Object Storage, nginx и т. п.).

import { createServer } from 'node:http';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const PORT = Number(process.argv[2] || process.env.PORT || 5173);
const HOST = process.argv[3] || process.env.HOST || '127.0.0.1';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml; charset=utf-8',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
};

const server = createServer((req, res) => {
  try {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    let pathname = decodeURIComponent(url.pathname);
    if (pathname.endsWith('/')) pathname += 'index.html';

    const filePath = normalize(join(ROOT, pathname));
    // Защита от выхода за пределы папки проекта.
    if (filePath !== ROOT && !filePath.startsWith(ROOT + sep)) {
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('403 Forbidden');
      return;
    }

    if (!existsSync(filePath) || !statSync(filePath).isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('404 Not Found');
      return;
    }

    const ext = extname(filePath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
      'X-Content-Type-Options': 'nosniff',
    });
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    createReadStream(filePath).pipe(res);
  } catch (error) {
    res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end(`500 ${error && error.message ? error.message : 'Server error'}`);
  }
});

server.listen(PORT, HOST, () => {
  const shownHost = HOST === '0.0.0.0' ? 'localhost' : HOST;
  console.log(`ВЯТГУ RUN запущен: http://${shownHost}:${PORT}/`);
  console.log(`Папка проекта: ${ROOT}`);
  console.log('Остановить сервер: Ctrl+C');
});

server.on('error', (error) => {
  if (error && error.code === 'EADDRINUSE') {
    console.error(`Порт ${PORT} уже занят. Попробуй другой: node scripts/serve.mjs ${PORT + 1}`);
  } else {
    console.error('Не удалось запустить сервер:', error);
  }
  process.exit(1);
});
