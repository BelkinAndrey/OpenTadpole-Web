// Optional static hosting. A single worker owns both pages, using the same
// model as Node. The normal dev and production servers never start it.
import { Lab } from '../neural/lab.js'

let lab
self.onconnect = ({ ports: [port] }) => {
  port.onmessage = ({ data: { action, data, seq } }) => {
    try {
      if (!lab) lab = new Lab(data.settings, data.topology)
      lab.sync(performance.now())
      if (action !== 'frame') {
        port.postMessage({ seq, result: lab.handle(action === 'join' ? 'project' : action, data) })
        return
      }
      const { meta, field, scent } = lab.frame(data)
      if (!field) return port.postMessage({ seq, result: meta })
      const values = new Float32Array(field.length + (scent?.length ?? 0))
      values.set(field)
      if (scent) values.set(scent, field.length)
      port.postMessage({ seq, result: { ...meta, offset: 0, buffer: values.buffer } }, [values.buffer])
    } catch (e) {
      port.postMessage({ seq, error: e.message })
    }
  }
}
