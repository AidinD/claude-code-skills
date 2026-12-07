#!/usr/bin/env node
// A static server for looking at a generated page in a browser. Read-only, localhost
// only, and it serves exactly one directory - it exists so the page can be opened
// without handing a browser a file:// path, nothing more.
import fs from "node:fs";
import http from "node:http";
import path from "node:path";

const dir = path.resolve(process.argv[2] || ".");
const port = Number(process.argv[3] || 8931);
const TYPES = { ".html": "text/html; charset=utf-8", ".json": "application/json", ".css": "text/css", ".js": "text/javascript" };

http
  .createServer((req, res) => {
    const rel = decodeURIComponent(new URL(req.url, "http://localhost").pathname).replace(/^\/+/, "") || "review-queue.html";
    const file = path.join(dir, rel);
    // Never serve outside the one directory, whatever the request says.
    if (!file.startsWith(dir) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404, { "content-type": "text/plain" });
      res.end("not here");
      return;
    }
    res.writeHead(200, { "content-type": TYPES[path.extname(file)] || "application/octet-stream" });
    fs.createReadStream(file).pipe(res);
  })
  .listen(port, "127.0.0.1", () => console.log(`serving ${dir} on http://localhost:${port}`));
