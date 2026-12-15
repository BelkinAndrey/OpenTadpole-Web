import { anchors, fixed, neuronDefaults, createTopology, headCenter, profileLength, sides, topologyVersion } from './anatomy.js'
import { randomStream } from './network.js'

export const maxNeurons = 8192
const maxEdges = 500000
const validKinds = ['direct', 'mod_exc', 'mod_inh']
const polarities = ['mixed', 'exc', 'inh']

function check(ok, message) {
  if (!ok) throw new Error(message)
}
function number(v, min, max, integer = false) {
  check(Number.isFinite(v) && (!integer || Number.isInteger(v)) && v >= min && v <= max,
    'Ожидается число от ' + min + ' до ' + max)
  return v
}
const idOk = id => typeof id === 'string' && /^[\p{L}\d_.:-]{1,80}$/u.test(id) && !['__proto__', 'all'].includes(id)
function position(p) {
  check(typeof p.label === 'string' && p.label.length <= 160, 'Проверьте название')
  number(p.x, -500000, 500000)
  number(p.y, -500000, 500000)
  for (const rgb of [p.rgb, p.connector_rgb]) if (rgb !== undefined) {
    check(Array.isArray(rgb) && rgb.length === 3, 'Проверьте RGB')
    for (const v of rgb) number(v, 0, 1)
  }
}
function ids(items) {
  const seen = new Set()
  for (const n of items) {
    check(idOk(n.id) && !seen.has(n.id), 'Некорректный или повторяющийся ID')
    seen.add(n.id)
  }
}

// Match the old anterior, middle and posterior channels to the new anatomy.
export function upgradeTopology(net) {
  if (net?.format_version === 3 && net.task === 'tadpole') {
    const graph = structuredClone(net)
    graph.format_version = topologyVersion
    for (const id of ['hunger', 'fatigue']) graph.neurons.push({ ...fixed.get(id) })
    return graph
  }
  if (![1, 2].includes(net?.format_version) || net.task !== 'tadpole') return net
  const graph = structuredClone(net)
  const first = graph.format_version === 1
  const channels = new Map()
  for (const side of sides) {
    for (const [i, index] of [0, 3, 7].entries()) channels.set('bend' + i + '_' + side, 'bend' + index + '_' + side)
    if (!first) continue
    for (const [i, index] of [0, 4, 7].entries()) channels.set('motor' + i + '_' + side, 'motor' + index + '_' + side)
    for (const [i, index] of [0, 2, 4].entries()) channels.set('skin' + i + '_' + side, 'skin' + index + '_' + side)
  }
  const cells = new Map()
  const free = []
  for (const n of graph.neurons) {
    const id = channels.get(n.id) ?? n.id
    const anchor = fixed.get(id)
    if (anchor) {
      check(!cells.has(id) && n.kind === anchor.kind, 'Конфликт канала ' + id)
      const standard = /^Изгиб [123] [ЛП]$/.test(n.label) ||
        (first && /^(Мышца [123]|Лоб|Щека|Затылок) [ЛП]$/.test(n.label))
      cells.set(id, { ...n, id, label: standard ? anchor.label : n.label, x: anchor.x, y: anchor.y })
    } else free.push(n)
  }
  graph.neurons = anchors.map(n => cells.get(n.id) ?? { ...n }).concat(free)
  for (const s of graph.synapses) {
    s.source = channels.get(s.source) ?? s.source
    s.target = channels.get(s.target) ?? s.target
  }
  graph.format_version = topologyVersion
  const layout = [...free, ...graph.groups, ...graph.ganglia]
  if (!first) {
    // Keep every user-created element at the same relative place on the body.
    const scale = profileLength / 15600
    for (const p of layout) { p.x *= scale; p.y *= scale }
    for (const g of graph.ganglia) g.radius *= scale
    for (const f of graph.groups) { f.w *= scale; f.h *= scale }
    return graph
  }
  const starter = createTopology()
  for (const p of layout) p.y += headCenter
  for (const n of free) {
    const preset = starter.neurons.find(p => p.id === n.id)
    if (preset && ((n.id === 'rhythm' && n.x === 0 && n.y === headCenter - 250) ||
      (n.id === 'relay_left' && n.x === -286 && n.y === headCenter - 128) ||
      (n.id === 'relay_right' && n.x === 286 && n.y === headCenter - 128)))
      Object.assign(n, { x: preset.x, y: preset.y })
  }
  // Only extend intact stock relay branches. Never add wiring to a user's
  // empty or modified motor circuit.
  for (const side of sides) {
    const source = 'relay_' + side
    const old = graph.synapses.filter(s => s.source === source && s.target.startsWith('motor'))
    if (old.length !== 3 || ![0,4,7].every((index,i) => old.some(s =>
      s.target === 'motor' + index + '_' + side && s.delay === [1,18,34][i] &&
      s.kind === 'direct' && s.weight === 1.1))) continue
    for (const s of starter.synapses.filter(s => s.source === source)) {
      const existing = old.find(e => e.target === s.target)
      if (existing) existing.delay = s.delay
      else graph.synapses.push({ ...s, id: 'wave_' + s.target })
    }
  }
  return graph
}

// Both the server and the import path enforce the anatomical constraints.
export function validateTopology(net) {
  for (const key of ['neurons','synapses','ganglia','groups'])
    check(Array.isArray(net?.[key]), 'Не найден раздел ' + key)
  if (net.look !== undefined) {
    const { hue, accent, pattern } = net.look ?? {}
    check(Number.isFinite(hue) && Number.isFinite(accent) && Number.isInteger(pattern) &&
      pattern >= 0 && pattern <= 0xffffffff && Object.keys(net.look).length === 3, 'Проверьте окрас головастика')
  }
  check(net.neurons.length <= maxNeurons && net.synapses.length <= maxEdges, 'Превышен размер сети')
  ids([...net.neurons, ...net.ganglia, ...net.groups])
  ids(net.synapses)
  const nodes = new Map(net.neurons.map(n => [n.id, n]))
  const sizes = new Map()
  for (const n of anchors) {
    const p = nodes.get(n.id)
    check(p && p.kind === n.kind && p.x === n.x && p.y === n.y, 'Закреплённый нейрон должен остаться на месте · ' + n.id)
  }
  for (const n of net.neurons) {
    position(n)
    check(fixed.has(n.id) || n.kind === 'inter', 'Создавать можно только интернейроны')
    check(polarities.includes(n.polarity) && ['reset','retain'].includes(n.reset_mode), 'Проверьте тип нейрона')
    number(n.threshold, -10000, 10000)
    number(n.v_min, -10000, 0)
    number(n.leak, 0, 1)
    number(n.refractory, 0, 10000, true)
    number(n.bias, -100, 100)
    number(n.noise_std, 0, 100)
    for (const type of ['exc', 'inh']) {
      number(n['mod_tau_' + type], .01, 3600)
      number(n['mod_gain_' + type], 0, 100)
    }
  }
  for (const g of net.ganglia) {
    position(g)
    number(g.radius, 30, 250000)
    check(Array.isArray(g.members) && g.members.length && g.members.length === new Set(g.members).size &&
      g.members.every(m => nodes.has(m) && !fixed.has(m)), 'Проверьте состав ганглия')
    sizes.set(g.id, g.members.length)
  }
  for (const g of net.groups) {
    position(g)
    number(g.w, 1, 1000000)
    number(g.h, 1, 1000000)
    check(/^#[a-f0-9]{6}$/i.test(g.color) && typeof g.comment === 'string', 'Проверьте свойства рамки')
  }
  let expanded = 0
  for (const s of net.synapses) {
    check(validKinds.includes(s.kind) && [s.source,s.target].every(id => nodes.has(id) || sizes.has(id)), 'Проверьте тип и концы связи')
    number(s.weight, -10000, 10000)
    number(s.delay, 1, 256, true)
    const polarity = nodes.get(s.source)?.polarity
    if (s.kind === 'direct') check(!(polarity === 'exc' && s.weight < 0 || polarity === 'inh' && s.weight > 0),
      'Знак связи противоречит полярности нейрона ' + s.source)
    expanded += (sizes.get(s.source) ?? 1) * (sizes.get(s.target) ?? 1)
    check(expanded <= maxEdges, 'С учётом коннекторов допускается до 500 000 связей')
  }
  return net
}

function generate(net, p, a, b, random, internal) {
  const kind = internal ? 'direct' : p.kind
  const existing = new Set(net.synapses.filter(s => s.kind === kind).map(s => s.source + '>' + s.target))
  const density = number(p.density, 0, 1)
  if (!density) return
  const log = Math.log1p(-density)
  let index = 0
  for (const src of a) {
    for (let j = -1; ; ) {
      j += 1 + (density === 1 ? 0 : Math.floor(Math.log1p(-random()) / log))
      if (j >= b.length) break
      const dst = b[j]
      if (src === dst || existing.has(src.id + '>' + dst.id)) continue
      if (p.max_distance && Math.hypot(src.x - dst.x, src.y - dst.y) > p.max_distance) continue
      let weight = p.weight
      if (kind === 'direct' && src.polarity !== 'mixed')
        weight = Math.abs(weight) * (src.polarity === 'exc' ? 1 : -1)
      else if (internal && random() >= p.excitatory) weight *= -1
      check(net.synapses.length < maxEdges, 'Уменьшите плотность связей')
      net.synapses.push({ id: p.id + '.s' + index++, source: src.id, target: dst.id, kind, weight, delay: p.delay })
    }
  }
}

export function addGanglion(net, p) {
  const random = randomStream(p.seed)
  number(p.count, 1, maxNeurons - net.neurons.length, true)
  const cells = Array.from({ length: p.count }, (_, i) => {
    const angle = random() * Math.PI * 2, radius = Math.sqrt(random()) * p.radius * .86
    const polarity = p.mode === 'neurons' ? (random() < p.excitatory ? 'exc' : 'inh') : 'mixed'
    return { ...neuronDefaults, ...p.neuron, id: p.id + '.n' + (i + 1), label: String(i + 1), polarity,
      x: p.x + radius * Math.cos(angle), y: p.y + radius * Math.sin(angle) }
  })
  const { id, label, x, y, radius } = p
  net.neurons.push(...cells)
  net.ganglia.push({ id, label, x, y, radius, members: cells.map(n => n.id) })
  generate(net, p, cells, cells, random, true)
}

export function connectGanglia(net, p) {
  check(p.source && p.target && p.source !== p.target, 'Выберите два разных ганглия')
  const nodes = new Map(net.neurons.map(n => [n.id, n]))
  const select = key => net.ganglia.find(g => g.id === p[key]).members.map(id => nodes.get(id))
    .filter(n => p[key + '_polarity'] === 'any' || p[key + '_polarity'] === n.polarity)
  generate(net, p, select('source'), select('target'), randomStream(p.seed), false)
}

// Place free interneurons in layers inside the head. Keep ganglia intact.
export function arrange(net) {
  const members = new Set(net.ganglia.flatMap(g => g.members))
  const free = net.neurons.filter(n => !fixed.has(n.id) && !members.has(n.id))
  const byId = new Map(free.map(n => [n.id, n]))
  const out = new Map(free.map(n => [n.id, []]))
  const incoming = new Set()
  for (const s of net.synapses) if (out.has(s.source) && byId.has(s.target)) {
    out.get(s.source).push(s.target)
    incoming.add(s.target)
  }
  const queue = free.filter(n => !incoming.has(n.id)).map(n => [n.id, 0])
  const visited = new Set(), columns = new Map()
  for (const n of free) {
    if (visited.has(n.id)) continue
    if (!queue.length) queue.push([n.id, 0])
    for (const [id, depth] of queue) {
      if (visited.has(id)) continue
      visited.add(id)
      const col = columns.get(depth) || 0
      Object.assign(byId.get(id), { x: -270 + 135 * (col % 5), y: headCenter - 280 + 110 * depth + Math.floor(col / 5) * 55 })
      columns.set(depth, col + 1)
      for (const target of out.get(id)) queue.push([target, depth + 1])
    }
    queue.length = 0
  }
}
