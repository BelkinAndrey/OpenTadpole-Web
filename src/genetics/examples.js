import { createTopology, fixed } from '../neural/anatomy.js'
import { createForager } from '../neural/example.js'
import { newGenome, newGene, newAxon, gradients, position, vector, targetType } from './genome.js'

// Replace explicit destinations with growth vectors and a local search radius.
// A receptor needs a record only if its parameters or outgoing connections differ.
function encode(net, name) {
  const genome = newGenome(name)
  const nodes = new Map(net.neurons.map(n => [n.id, n]))
  for (const n of net.neurons) {
    const edges = net.synapses.filter(s => s.source === n.id)
    const base = fixed.get(n.id)
    if (!edges.length && base && JSON.stringify(n) === JSON.stringify(base)) continue
    const gene = newGene('neuron', gradients(n), base?.id)
    gene.id = n.id
    gene.label = n.label
    for (const k in gene.neuron) gene.neuron[k] = n[k]
    gene.axons = edges.map(({ target, delay, weight, kind }) => {
      const to = nodes.get(target)
      return { ...newAxon(), ...vector(n, to), target: to === n ? 'self' : targetType(to),
        tolerance: 1.5, delay, weight, kind }
    })
    genome.genes.push(gene)
  }
  genome.genes.sort((a,b) => Number(!!a.anchor) - Number(!!b.anchor))
  return genome
}

export function examples() {
  const wave = encode(createTopology(), 'Ритм плавания')
  const reflex = structuredClone(wave)
  reflex.name = 'Ритм и касание'
  for (const [side, across, suffix] of [['left', 24, 'Л'], ['right', 76, 'П']]) {
    const g = newGene('ganglion', { along: 19, across })
    g.id = 'touch_' + side
    g.label = 'Рефлекс ' + suffix
    Object.assign(g.group, { count: 6, radius: 2.25, excitatory: 100, density: 15 })
    Object.assign(g.neuron, { reset_mode: 'reset', refractory: 18 })
    const receptor = newGene('neuron', null, 'skin2_' + side)
    receptor.axons.push({ ...newAxon(), ...vector(position(receptor), position(g)), target: 'port', weight: 1.15 })
    for (let i = 3; i <= 6; i++) {
      const m = fixed.get('motor' + i + '_' + side)
      g.axons.push({ ...newAxon(), ...vector(position(g), m), target: 'motor', weight: .22, tolerance: .8 })
    }
    reflex.genes.push(g, receptor)
  }
  return [reflex, wave, encode(createForager(), 'Поиск пищи')]
}
