import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { dirname, extname, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { labAPI } from './lab-server.js'

const root = resolve(dirname(fileURLToPath(import.meta.url)), 'dist')
const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css',
  '.svg': 'image/svg+xml', '.woff': 'font/woff', '.woff2': 'font/woff2' }
await readFile(resolve(root, 'index.html')).catch(() => {
  throw new Error('Сначала выполните npm run build')
})
const port = Number(process.env.PORT || 4173)
createServer(async (req, res) => {
  if (req.url === '/api/lab') return labAPI(req, res)
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405, { Allow: 'GET, HEAD' }).end(); return }
  try {
    const path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname)
    const file = resolve(root, '.' + (path === '/' ? '/index.html' : path))
    if (!file.startsWith(root + sep)) { res.writeHead(404).end(); return }
    const data = await readFile(file)
    res.writeHead(200, { 'Content-Type': mime[extname(file)] || 'application/octet-stream',
      'Content-Length': data.length })
    res.end(req.method === 'HEAD' ? undefined : data)
  } catch { res.writeHead(404).end() }
}).listen(port, process.env.HOST || '0.0.0.0', () => console.log('OpenTadpole: http://localhost:' + port))
