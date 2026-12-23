const http = require('node:http');
const { readFile } = require('node:fs/promises');
const { resolve, extname, sep } = require('node:path');

const types = { '.png': 'image/png', '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.woff2': 'font/woff2', '.woff': 'font/woff', '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' };
function createDashboardServer(root = resolve('dashboard-dist')) {
return http.createServer(async (request, response) => {
  try {
    const path = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
    const filename = resolve(root, '.' + (path.endsWith('/') ? path + 'index.html' : path));
    if (!filename.startsWith(root + sep)) { response.writeHead(403); response.end(); return; }
    const content = await readFile(filename);
    response.writeHead(200, { 'Content-Type': types[extname(filename)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    response.end(content);
  } catch {
    response.writeHead(404); response.end('Not found');
  }
});
}
if (require.main === module) {
const server = createDashboardServer();
let port = Number(process.env.DASHBOARD_PORT || 4173);
server.on('error', error => {
  if (error.code === 'EADDRINUSE' && !process.env.CI) { port += 1; server.listen(port, '127.0.0.1'); }
  else { console.error(error); process.exitCode = 1; }
});
server.on('listening', () => console.log(`Benchmark dashboard: http://127.0.0.1:${port}`));
server.listen(port, '127.0.0.1');
}
module.exports = { createDashboardServer };