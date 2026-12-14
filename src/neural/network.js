// JavaScript port of spiking-bug/server/engine.py. Delayed currents are
// summed by destination and channel, including simultaneous group spikes.
export const tickTime = .01
const clip = (v, min, max) => Math.min(max, Math.max(min, v))
export function randomStream(seed) {
  let state = seed >>> 0
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state / 4294967296
  }
}

export class Network {
  constructor(topology) {
    this.nodes = topology.neurons
    this.ids = this.nodes.map(n => n.id)
    this.index = new Map(this.ids.map((id, i) => [id, i]))
    const size = this.nodes.length
    this.groups = new Map(topology.ganglia.map(g => [g.id, g.members.map(id => this.index.get(id))]))
    this.outgoing = this.nodes.map(() => [])
    let slots = 2
    for (const s of topology.synapses) {
      slots = Math.max(slots, s.delay + 1)
      const targets = this.groups.get(s.target) ?? [this.index.get(s.target)]
      for (const i of this.groups.get(s.source) ?? [this.index.get(s.source)]) {
        const polarity = this.nodes[i].polarity
        let w = s.weight
        if (this.groups.has(s.source) && s.kind === 'direct' && polarity !== 'mixed')
          w = Math.abs(w) * (polarity === 'exc' ? 1 : -1)
        const channel = s.kind === 'mod_exc' ? 2 : s.kind === 'mod_inh' ? 3 : w < 0 ? 1 : 0
        this.outgoing[i].push({ targets, w, delay: s.delay, channel })
      }
    }
    this.queue = Array.from({ length: slots }, () => new Float32Array(size * 4))
    this.recoveryE = this.nodes.map(n => Math.exp(-tickTime / n.mod_tau_exc))
    this.recoveryI = this.nodes.map(n => Math.exp(-tickTime / n.mod_tau_inh))
    for (const key of ['v','exc','inh','input']) this[key] = new Float32Array(size)
    this.exc.fill(1)
    this.inh.fill(1)
    this.refr = new Uint16Array(size)
    this.counts = new Float64Array(size)
    this.spikes = new Uint8Array(size)
    this.tick = 0
    this.history = []
    this.previous = new Float64Array(size)
    this.random = randomStream(42)
  }

  inject(id, current) {
    const index = this.index.get(id)
    if (index === undefined) throw new Error('Нейрон не найден')
    this.input[index] += current
  }

  step() {
    const { nodes, queue, v, exc, inh, refr, input, spikes, counts, tick } = this
    const due = queue[tick % queue.length]
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i], p = i * 4
      exc[i] = clip(1 + (exc[i] - 1) * this.recoveryE[i] + due[p + 2] * n.mod_gain_exc, 0, 10)
      inh[i] = clip(1 + (inh[i] - 1) * this.recoveryI[i] + due[p + 3] * n.mod_gain_inh, 0, 10)
      const noise = n.noise_std ? n.noise_std * Math.sqrt(-2 * Math.log(1 - this.random())) *
        Math.cos(2 * Math.PI * this.random()) : 0
      v[i] = clip(v[i] * (1 - n.leak) + due[p] * exc[i] + due[p + 1] * inh[i] +
        n.bias + input[i] + noise, n.v_min, 1e6)
      spikes[i] = !refr[i] && v[i] >= n.threshold
      if (refr[i]) refr[i]--
      if (!spikes[i]) continue
      counts[i]++
      if (n.reset_mode === 'reset') v[i] = 0
      refr[i] = n.refractory
      for (const edge of this.outgoing[i]) {
        const slot = queue[(tick + edge.delay) % queue.length]
        for (const target of edge.targets) slot[target * 4 + edge.channel] += edge.w
      }
    }
    input.fill(0)
    due.fill(0)
    if (++this.tick % 10 === 0) this.sample()
    return spikes
  }

  sample() {
    const delta = this.counts.map((v, i) => v - this.previous[i])
    this.previous.set(this.counts)
    const spikes = delta.reduce((a, b) => a + b, 0)
    const rates = { all: 10 * spikes / this.nodes.length }
    for (const [id, members] of this.groups)
      rates[id] = 10 * members.reduce((sum, i) => sum + delta[i], 0) / members.length
    this.history.push({ t: this.tick * tickTime, spikes, rates })
    if (this.history.length > 300) this.history.shift()
  }

  activity() {
    const a = { ids: this.ids.slice(0, 2000), sampled: this.ids.length > 2000 }
    for (const key of ['v','exc','inh','counts']) a[key] = Array.from(this[key].subarray(0, 2000))
    return a
  }
}
