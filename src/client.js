import { readSettings, settingsKey } from './sim/settings.js'
import { createForager, isOriginalForager } from './neural/example.js'

const projectKey = 'opentadpole.connectome.v1'
const sessionKey = 'opentadpole.session'
const randomId = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('')
let id = randomId(), joined, worker, seq = 0
try {
  id = localStorage.getItem(sessionKey) || id
  localStorage.setItem(sessionKey, id)
} catch {}

const waiting = new Map()
function staticRequest(action, data) {
  if (!worker) {
    if (!window.SharedWorker) throw new Error('В этом браузере требуется сервер npm start')
    worker = new SharedWorker(new URL('./sim/physics.worker.js', import.meta.url), { type: 'module' })
    worker.port.onmessage = ({ data: reply }) => {
      const { resolve, reject } = waiting.get(reply.seq)
      waiting.delete(reply.seq)
      if (reply.error) reject(new Error(reply.error))
      else resolve(reply.result)
    }
    worker.onerror = () => {
      for (const { reject } of waiting.values()) reject(new Error('Не удалось запустить симуляцию. Запустите npm start.'))
      waiting.clear()
      worker = undefined
    }
  }
  return new Promise((resolve, reject) => {
    waiting.set(++seq, { resolve, reject })
    worker.port.postMessage({ seq, action, data })
  })
}

export function persist(project) {
  try {
    localStorage.setItem(projectKey, JSON.stringify(project.topology))
  } catch {
    window.dispatchEvent(new CustomEvent('storageError'))
  }
}

async function request(action, data = {}) {
  // Static builds keep saved networks in the browser, including on first load.
  if (import.meta.env.VITE_STATIC === 'true' || worker) return staticRequest(action, data)
  const response = await fetch('./api/lab', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id, action, data }) })
  if (action === 'join' && [404, 405, 501].includes(response.status)) return staticRequest(action, data)
  if (response.status === 410 && action !== 'join') {
    joined = undefined
    await join()
    return request(action, data)
  }
  if (response.headers.get('Content-Type') === 'application/octet-stream') {
    const buffer = await response.arrayBuffer()
    const offset = new DataView(buffer).getUint32(0, true)
    const result = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, offset - 4)))
    result.buffer = buffer
    result.offset = offset
    return result
  }
  if (!response.headers.get('Content-Type')?.includes('application/json'))
    throw new Error('Для работы коннектома запустите сервер npm start')
  const result = await response.json()
  if (!response.ok) throw new Error(result.error || 'Ошибка сервера')
  return result
}

async function updateExample(session) {
  const { topology, revision } = session.project
  if (!isOriginalForager(topology)) return session
  try {
    const updated = await request('topology', { topology: createForager(), revision })
    persist(updated.project)
    return updated
  } catch (error) {
    // Another tab may have updated or edited the graph between requests.
    const current = await request('project')
    if (current.project.revision === revision) throw error
    return current
  }
}

export function join() {
  if (!joined) {
    let saved
    try { saved = JSON.parse(localStorage.getItem(projectKey)) || undefined } catch {}
    joined = request('join', { settings: readSettings(), topology: saved }).then(updateExample).catch(e => {
      joined = undefined
      throw e
    })
  }
  return joined
}

let changes = Promise.resolve()
export function command(action, data) {
  const pending = changes.then(async () => {
    await join()
    const result = await request(action, data)
    if (result.project) persist(result.project)
    try { localStorage.setItem(settingsKey, JSON.stringify(result.settings)) } catch {}
    return result
  })
  changes = pending.catch(() => {})
  return pending
}

export async function observe(action, data) {
  await join()
  await changes
  return request(action, data)
}

// A trial uses a separate request so ordinary commands never wait behind it.
export async function trialStream(data, signal) {
  if (import.meta.env.VITE_STATIC === 'true' || worker) return null
  const response = await fetch('./api/lab', { method:'POST', headers:{'Content-Type':'application/json'},
    body:JSON.stringify({id, action:'trial', data}), signal })
  if ([404,405,501,503].includes(response.status)) return null
  if (!response.ok) throw Error((await response.json()).error || 'Ошибка испытания')
  return response.body
}
