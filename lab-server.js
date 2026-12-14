import { Lab } from './src/neural/lab.js'

const sessions = new Map()
const idle = 30 * 60 * 1000

// One binary response per rendered frame. The leading JSON block is padded
// to align the following Float32Array views without copying on the client.
function sendFrame(res, { meta, field, scent }) {
  if (!field) return res.end(JSON.stringify(meta))
  const json = Buffer.from(JSON.stringify(meta))
  const offset = 4 + Math.ceil(json.length / 4) * 4
  const head = Buffer.alloc(offset, 32)
  head.writeUInt32LE(offset)
  json.copy(head, 4)
  res.setHeader('Content-Type', 'application/octet-stream')
  res.setHeader('Content-Length', offset + field.byteLength + (scent?.byteLength ?? 0))
  res.write(head)
  res.write(Buffer.from(field.buffer))
  res.end(scent ? Buffer.from(scent.buffer) : undefined)
}

export async function labAPI(req, res, next) {
  if (req.url !== '/api/lab') return next()
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('Content-Type', 'application/json')
  try {
    if (req.method !== 'POST' || !req.headers['content-type']?.startsWith('application/json'))
      return res.writeHead(405).end()
    const buffers = []
    let size = 0
    for await (const chunk of req) {
      size += chunk.length
      if (size > 12 * 1024 * 1024) throw new Error('Документ превышает 12 МБ')
      buffers.push(chunk)
    }
    const { id, action, data = {} } = JSON.parse(Buffer.concat(buffers).toString())
    if (typeof id !== 'string' || !/^[a-f0-9]{32}$/.test(id)) throw new Error('Неверный сеанс')
    const now = performance.now()
    for (const [key, s] of sessions) if (now - s.last > idle) sessions.delete(key)
    let lab = sessions.get(id)
    if (!lab && action === 'join') {
      if (sessions.size >= 32) throw new Error('Нет свободных сеансов')
      lab = new Lab(data.settings, data.topology)
      sessions.set(id, lab)
    }
    if (!lab) return res.writeHead(410).end('{}')
    lab.sync(now)
    if (action === 'frame') return sendFrame(res, lab.frame(data))
    res.end(JSON.stringify(lab.handle(action === 'join' ? 'project' : action, data)))
  } catch (e) {
    res.writeHead(400).end(JSON.stringify({ error: e.message }))
  }
}
