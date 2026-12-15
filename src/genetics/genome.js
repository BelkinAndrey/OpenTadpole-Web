import { anchors, fixed, neuronDefaults, noseY, profile, profileLength, createTopology } from '../neural/anatomy.js'
import { addGanglion, validateTopology, maxNeurons } from '../neural/topology.js'
import { randomStream } from '../neural/network.js'
import { skinPoint } from '../sim/tadpole.js'

export const unit = profileLength / 100
export const clamp = (x, min, max) => Math.min(max, Math.max(min, x))
export const round = x => Math.round(x * 10000) / 10000
export const targets = {
  any: 'Любой нейрон', exc: 'Возбуждающий', inh: 'Тормозящий', inter: 'Интернейрон',
  sensor: 'Рецептор', motor: 'Мотонейрон', skin: 'Кожный рецептор', bend: 'Проприорецептор',
  food: 'Запах пищи', threat: 'Запах угрозы', state: 'Голод или усталость', port: 'Порт ганглия', self: 'Самосвязь',
}
export const kinds = { direct: 'Прямой', mod_exc: 'Модуляция E', mod_inh: 'Модуляция I' }
export const polarities = { mixed: 'Смешанный', exc: 'Возбуждающий', inh: 'Тормозящий' }
export const cellFields = {
  threshold: ['Порог', -10000, 10000, .05], bias: ['Постоянный ток', -100, 100, .01],
  leak: ['Утечка', 0, 1, .01], refractory: ['Рефрактерность, такты', 0, 10000, 1],
  v_min: ['Минимум потенциала', -10000, 0, 1], noise_std: ['Шум', 0, 100, .01],
  mod_tau_exc: ['Время E, с', .01, 3600, .1], mod_tau_inh: ['Время I, с', .01, 3600, .1],
  mod_gain_exc: ['Усиление E', 0, 100, .1], mod_gain_inh: ['Усиление I', 0, 100, .1],
}
export const groupFields = {
  count: ['Нейронов', 1, maxNeurons - anchors.length, 1], radius: ['Радиус, % длины', .04, 100, .1],
  density: ['Плотность, %', 0, 100, .5], excitatory: ['Возбуждающих, %', 0, 100, 1],
  weight: ['Внутренний вес', 0, 10000, .05], delay: ['Задержка, такты', 1, 256, 1],
  maxDistance: ['Дальность, % · 0 без лимита', 0, 100, .1], seed: ['Зерно генерации', 0, 2147483647, 1],
}
export const axonFields = {
  angle: ['Направление, °', 0, 360, 1], distance: ['Длина, % тела', 0, 150, .1],
  tolerance: ['Радиус поиска, %', 0, 150, .1], count: ['Контактов до', 1, maxNeurons, 1],
  weight: ['Вес', -10000, 10000, .05], delay: ['Задержка, такты', 1, 256, 1],
}
const integerKeys = new Set(['delay', 'count', 'seed', 'refractory'])
export const isIntegerField = k => integerKeys.has(k)
export const genomeKey = 'opentadpole.genomes.v1'
export const id = () => 'g' + crypto.getRandomValues(new Uint32Array(2)).join('')
export const newAxon = () => ({ angle: 180, distance: 10, tolerance: 3, count: 1, target: 'any', kind: 'direct', weight: 1, delay: 1 })
export const groupDefaults = () => ({
  count: 8, radius: 2, density: 12, excitatory: 75, mode: 'neurons', weight: .4, delay: 1, maxDistance: 0, seed: 42,
})
export const newGenome = (name = 'Новый геном') => ({ format: 'opentadpole.genome', version: 1, name, genes: [] })

// Across is a fraction of the local width, not a fraction of a bounding rectangle.
export function position({ along, across, anchor }) {
  if (anchor) return fixed.get(anchor)
  return skinPoint(profile, along / 100, 1 - across / 50)
}
export function gradients({ x, y }) {
  const along = clamp((y - noseY) / unit, 0, 100)
  const left = skinPoint(profile, along / 100, 1).x
  const right = skinPoint(profile, along / 100, -1).x
  return { along, across: right - left < .001 ? 50 : clamp(100 * (x - left) / (right - left), 0, 100) }
}
export function vector(from, to) {
  const dx = to.x - from.x, dy = to.y - from.y
  return { angle: (Math.atan2(dx, -dy) * 180 / Math.PI + 360) % 360, distance: Math.hypot(dx, dy) / unit }
}
export function tip(from, axon) {
  const a = axon.angle * Math.PI / 180
  return { x: from.x + Math.sin(a) * axon.distance * unit, y: from.y - Math.cos(a) * axon.distance * unit }
}

export function newGene(type = 'neuron', at = { along: 15, across: 50 }, anchor) {
  const base = anchor ? fixed.get(anchor) : neuronDefaults
  const neuron = Object.fromEntries([...Object.keys(cellFields), 'polarity', 'reset_mode'].map(k => [k, base[k]]))
  return {
    id: anchor || id(), type, label: anchor ? base.label : type === 'ganglion' ? 'Ганглий' : 'Нейрон',
    ...(anchor ? { anchor, ...gradients(base) } : at), neuron, axons: [],
    ...(type === 'ganglion' ? { group: groupDefaults() } : {}),
  }
}

function ensure(condition, message = 'Проверьте формат генома') {
  if (!condition) throw new Error(message)
}
function fields(item, schema) {
  for (const [k, [title, min, max]] of Object.entries(schema)) {
    const n = item?.[k]
    ensure(Number.isFinite(n) && n >= min && n <= max && (!isIntegerField(k) || Number.isInteger(n)), 'Проверьте поле «' + title + '»')
  }
}
function checkGenome(genome) {
  ensure(genome?.format === 'opentadpole.genome' && genome.version === 1 && Array.isArray(genome.genes) &&
    typeof genome.name === 'string' && genome.name.length <= 160)
  const ids = new Set()
  let cells = anchors.length, rules = 0
  for (const g of genome.genes) {
    ensure(g && ['neuron', 'ganglion'].includes(g.type) && typeof g.label === 'string' && g.label.length <= 160)
    ensure(typeof g.id === 'string' && /^[a-zA-Z0-9_-]{1,48}$/.test(g.id) && !ids.has(g.id), 'Проверьте идентификатор гена')
    ids.add(g.id)
    fields(g, { along: ['Нос → хвост', 0, 100], across: ['Лево → право', 0, 100] })
    if (g.anchor !== undefined) {
      ensure(g.type === 'neuron' && fixed.has(g.anchor) && g.id === g.anchor)
      const { along, across } = gradients(fixed.get(g.anchor))
      ensure(Math.abs(g.along - along) < .0001 && Math.abs(g.across - across) < .0001,
        'Координаты базового нейрона закреплены')
    } else ensure(!fixed.has(g.id))
    fields(g.neuron, cellFields)
    ensure(typeof g.neuron.polarity === 'string' && Object.hasOwn(polarities, g.neuron.polarity) &&
      ['retain','reset'].includes(g.neuron.reset_mode))
    if (g.type === 'ganglion') {
      fields(g.group, groupFields)
      ensure(['neurons','synapses'].includes(g.group.mode))
      cells += g.group.count
    } else {
      ensure(g.group === undefined)
      if (!g.anchor) cells++
    }
    ensure(Array.isArray(g.axons))
    rules += g.axons.length
    for (const a of g.axons) {
      fields(a, axonFields)
      ensure(typeof a.target === 'string' && Object.hasOwn(targets, a.target) &&
        typeof a.kind === 'string' && Object.hasOwn(kinds, a.kind))
    }
  }
  ensure(cells <= maxNeurons && rules <= 500000, 'Геном превышает допустимый размер сети')
}

function accepts(type, n) {
  if (type === 'port') return !!n.members
  if (n.members) return false
  if (type === 'any') return true
  if (type === 'exc' || type === 'inh') return n.polarity === type
  if (type === 'state') return n.id === 'hunger' || n.id === 'fatigue'
  if (['skin','food','threat','bend'].includes(type)) return fixed.has(n.id) && n.id.startsWith(type)
  return n.kind === type
}
export function targetType(n) {
  return n.members ? 'port' : n.kind === 'sensor' ? ['skin','food','threat','bend','state'].find(k => accepts(k,n)) : n.kind
}
export function signedWeight(gene, axon) {
  if (gene.type === 'ganglion' || axon.kind !== 'direct' || gene.neuron.polarity === 'mixed') return axon.weight
  return Math.abs(axon.weight) * (gene.neuron.polarity === 'inh' ? -1 : 1)
}

// Pass 1 creates all anatomical endpoints and seeded ganglia. No axon refers to
// a gene by name, so a change of position can redirect a contact in pass 2.
export function synthesize(genome) {
  checkGenome(genome)
  const net = createTopology(false)
  if (genome.look !== undefined) net.look = { ...genome.look }
  const sources = new Map(), owners = new Map(), projections = []
  const base = new Map(net.neurons.map(n => [n.id, n]))
  for (const g of genome.genes) {
    const point = position(g)
    const cell = Object.fromEntries([...Object.keys(cellFields), 'polarity', 'reset_mode'].map(k => [k, g.neuron[k]]))
    const spec = { id: g.anchor || 'gene_' + g.id, label: g.label, x: point.x, y: point.y }
    if (g.type === 'ganglion') {
      const p = g.group
      addGanglion(net, { ...p, ...spec, neuron: cell, radius: p.radius * unit, density: p.density / 100,
        excitatory: p.excitatory / 100, max_distance: p.maxDistance * unit })
      const group = net.ganglia.at(-1)
      sources.set(g.id, group)
      for (const id of group.members) owners.set(id, g.id)
    } else {
      const n = g.anchor ? Object.assign(base.get(g.anchor), cell, spec) : { ...neuronDefaults, ...cell, ...spec }
      if (!g.anchor) net.neurons.push(n)
      sources.set(g.id, n)
    }
    owners.set(spec.id, g.id)
  }
  const endpoints = [...net.neurons, ...net.ganglia]
  const points = new Map(endpoints.map(n => [n.id, n]))
  for (const g of genome.genes) {
    const source = sources.get(g.id)
    for (const [index, a] of g.axons.entries()) {
      const end = tip(source, a)
      const hits = []
      for (const n of endpoints) {
        if (a.target === 'self' ? n !== source : owners.get(n.id) === g.id || !accepts(a.target, n)) continue
        const d = Math.hypot(end.x - n.x, end.y - n.y)
        if (d <= a.tolerance * unit + 1e-6) hits.push({ n, d })
      }
      hits.sort((a,b) => a.d - b.d || (a.n.id < b.n.id ? -1 : a.n.id > b.n.id ? 1 : 0))
      const contacts = hits.slice(0, a.count).map(hit => hit.n)
      const weight = signedWeight(g, a)
      projections.push({ gene: g.id, index, source, end, contacts, weight, axon: a })
      for (const [i, target] of contacts.entries()) {
        ensure(net.synapses.length < 500000, 'Слишком много связей')
        net.synapses.push({ id: 'axon_' + source.id + '.' + index + '.' + i, source: source.id, target: target.id,
          kind: a.kind, weight, delay: a.delay })
      }
    }
  }
  return { net: validateTopology(net), sources, owners, points, projections, missed: projections.filter(p => !p.contacts.length) }
}

// Anchors keep their identity on duplication: the copy is a movable interneuron.
export function duplicate(g) {
  const copy = structuredClone(g)
  delete copy.anchor
  copy.id = id()
  copy.label = g.label.slice(0, 148) + ' · копия'
  copy.across = g.across > 80 ? g.across - 12 : g.across + 12
  copy.along = clamp(g.along + (g.along > 94 ? -3 : 3), 1, 99)
  return copy
}
export function mutate(gene, strength, seed) {
  const g = structuredClone(gene), random = randomStream(seed)
  const delta = () => (random() * 2 - 1) * strength / 100
  const vary = (v, max, min = 0, scale = Math.max(.1, Math.abs(v))) => clamp(round(v + delta() * scale), min, max)
  if (!g.anchor) {
    g.along = vary(g.along, 100, 0, 10)
    g.across = vary(g.across, 100, 0, 35)
  }
  g.neuron.threshold = vary(g.neuron.threshold, 10000, -10000)
  g.neuron.leak = vary(g.neuron.leak, 1)
  g.neuron.bias = vary(g.neuron.bias, 100, -100)
  if (g.group) {
    g.group.radius = vary(g.group.radius, 100, .04)
    g.group.density = vary(g.group.density, 100, 0, 10)
    g.group.excitatory = vary(g.group.excitatory, 100, 0, 20)
  }
  for (const a of g.axons) {
    a.angle = round((a.angle + delta() * 30 + 360) % 360)
    a.distance = vary(a.distance, 150, 0, 5)
    a.weight = vary(a.weight, 10000, -10000)
    a.delay = Math.round(vary(a.delay, 256, 1))
  }
  return g
}

// The crossover plane is expressed in the same gradient as development.
// A displaced copy of the same locus can cross the plane. Keep it only once.
export function cross(a, b, cut) {
  ensure(Number.isFinite(cut) && cut>=0 && cut<=100,'Проверьте точку скрещивания')
  const child = newGenome((a.name + ' × ' + b.name).slice(0,160))
  const prefix = a.genes.filter(g=>g.along<cut)
  const used = new Set(prefix.map(g=>g.id))
  const suffix = b.genes.filter(g=>g.along>=cut && !used.has(g.id))
  child.genes = structuredClone([...prefix,...suffix])
  return child
}
