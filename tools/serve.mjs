/*
 * Minimal static server for the self-hosted build.
 *
 *   node tools/serve.mjs [port] [root]
 *
 * Correct MIME types for .wasm/.data, byte-range support (Unity's loader uses
 * it for streaming), long-lived caching for immutable Build/ assets, and
 * optional gzip for text assets.
 */
import http from "node:http";
import { createReadStream, statSync, readFileSync } from "node:fs";
import { extname, join, normalize, resolve, sep } from "node:path";
import { gzipSync } from "node:zlib";

const PORT = Number(process.argv[2] || process.env.PORT || 8787);
const ROOT = resolve(process.argv[3] || ".");

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".data": "application/octet-stream",
  ".wasm": "application/wasm",
  ".symbols": "application/octet-stream",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".wav": "audio/wav",
  ".mp3": "audio/mpeg",
  ".ogg": "audio/ogg",
  ".ttf": "font/ttf",
  ".otf": "font/otf",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
};

const COMPRESSIBLE = new Set([".html", ".js", ".mjs", ".css", ".json", ".svg", ".txt", ".md"]);
const gzipCache = new Map();

function notFound(res) {
  res.writeHead(404, { "content-type": "text/plain; charset=utf-8" }).end("404 Not Found");
}

const server = http.createServer((req, res) => {
  const started = Date.now();
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
  } catch (e) {
    return notFound(res);
  }
  if (pathname.endsWith("/")) pathname += "index.html";

  if (process.env.ACCESS_LOG) {
    const originalWriteHead = res.writeHead.bind(res);
    res.writeHead = (status, headers) => {
      console.log(`${status} ${req.method} ${pathname} ${Date.now() - started}ms`);
      return originalWriteHead(status, headers);
    };
  }
  const filePath = normalize(join(ROOT, pathname));
  if (filePath !== ROOT && !filePath.startsWith(ROOT + sep)) {
    res.writeHead(403, { "content-type": "text/plain; charset=utf-8" }).end("403 Forbidden");
    return;
  }

  let stat;
  try {
    stat = statSync(filePath);
    if (stat.isDirectory()) return notFound(res);
  } catch (e) {
    return notFound(res);
  }

  const ext = extname(filePath).toLowerCase();
  const type = MIME[ext] || "application/octet-stream";
  const headers = {
    "content-type": type,
    "accept-ranges": "bytes",
    "cache-control": pathname.includes("/Build/") ? "public, max-age=31536000, immutable" : "no-cache",
    "access-control-allow-origin": "*",
  };

  // gzip text assets when the client accepts it
  if (COMPRESSIBLE.has(ext) && /\bgzip\b/.test(req.headers["accept-encoding"] || "")) {
    let body = gzipCache.get(filePath);
    if (!body || body.mtimeMs !== stat.mtimeMs) {
      body = { mtimeMs: stat.mtimeMs, buf: gzipSync(readFileSync(filePath)) };
      gzipCache.set(filePath, body);
    }
    headers["content-encoding"] = "gzip";
    headers["vary"] = "accept-encoding";
    headers["content-length"] = body.buf.length;
    res.writeHead(200, headers);
    if (req.method === "HEAD") return res.end();
    res.end(body.buf);
    return;
  }

  headers["content-length"] = stat.size;

  const range = req.headers.range;
  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
    if (match) {
      let start = match[1] === "" ? null : Number(match[1]);
      let end = match[2] === "" ? null : Number(match[2]);
      if (start === null && end !== null) {
        start = Math.max(0, stat.size - end);
        end = stat.size - 1;
      } else {
        start = start ?? 0;
        end = end === null ? stat.size - 1 : Math.min(end, stat.size - 1);
      }
      if (start > end || start >= stat.size) {
        res.writeHead(416, { "content-range": `bytes */${stat.size}` }).end();
        return;
      }
      headers["content-range"] = `bytes ${start}-${end}/${stat.size}`;
      headers["content-length"] = end - start + 1;
      res.writeHead(206, headers);
      if (req.method === "HEAD") return res.end();
      createReadStream(filePath, { start, end }).pipe(res);
      return;
    }
  }

  res.writeHead(200, headers);
  if (req.method === "HEAD") return res.end();
  createReadStream(filePath).pipe(res);
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`serving ${ROOT} at http://127.0.0.1:${PORT}`);
});
