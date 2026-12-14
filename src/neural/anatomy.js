// Fixed channels share the swimmer's anatomical convention: positive side is left.
import { Tadpole, bodyLength, skinPoint } from '../sim/tadpole.js'

/** @type {Omit<import('../editor/types').Neuron, 'id' | 'x' | 'y'>} */
export const neuronDefaults = {
  label: 'Нейрон', kind: 'inter', threshold: 1, leak: .08, v_min: -100,
  v_reset: 0, refractory: 2, noise_std: 0, bias: 0, reset_mode: 'retain',
  mod_tau_exc: 2, mod_tau_inh: 2, mod_gain_exc: 1, mod_gain_inh: 1, polarity: 'mixed',
}

export const sides = ['left', 'right']
export const stations = [.06, .12, .18, .24, .30]
// Interleave sensing and actuation along the tail, from its base to the tip.
export const proprioceptors = [.325, .39, .47, .55, .63, .71, .79, .89]
export const muscles = [.35, .43, .51, .59, .67, .75, .83, .93]
export const profileLength = 780 * 20 * 5
export const topologyVersion = 4
export const noseY = -profileLength / 2
export const headCenter = noseY + .16 * profileLength
const model = new Tadpole(32, 18)
model.angle = Math.PI / 2
model.updateWorld()
export const profile = model.mesh.map((v, i) => (v - model.mesh[i % 2]) * profileLength / bodyLength + (i % 2 ? noseY : 0))

export const anchors = []
function anchor(id, label, { x, y }, kind = 'sensor') {
  anchors.push({ ...neuronDefaults, id, label, x, y, kind, reset_mode: 'reset', leak: .025 })
}
anchor('skin_nose', 'Нос', skinPoint(profile, 0))
anchor('hunger', 'Голод', { x: -3800, y: headCenter - 1250 })
anchor('fatigue', 'Усталость', { x: 3800, y: headCenter - 1250 })
for (const side of sides) {
  const sign = side === 'left' ? 1 : -1, suffix = sign > 0 ? ' Л' : ' П'
  anchor('food_' + side, 'Пища' + suffix, skinPoint(profile, .037, sign * .38))
  anchor('threat_' + side, 'Угроза' + suffix, skinPoint(profile, .071, sign * .58))
  stations.forEach((s, i) => {
    anchor('skin' + i + '_' + side, 'Кожа ' + (i + 1) + suffix, skinPoint(profile, s, sign))
  })
  muscles.forEach((s, i) => {
    anchor('motor' + i + '_' + side, 'Мышца ' + (i + 1) + suffix, skinPoint(profile, s, sign * .77), 'motor')
  })
  proprioceptors.forEach((s, i) => {
    anchor('bend' + i + '_' + side, 'Изгиб ' + (i + 1) + suffix, skinPoint(profile, s, sign * .63))
  })
}
export const fixed = new Map(anchors.map(n => [n.id, n]))
export const labels = Object.fromEntries(anchors.map(n => [n.id, n.label]))
export const bindings = Object.fromEntries(anchors.map(n => [n.id, n.id]))

export function createTopology(starter = true) {
  const neurons = structuredClone(anchors), synapses = []
  const net = { format_version: topologyVersion, task: 'tadpole', neurons, synapses, ganglia: [], groups: [] }
  if (!starter) return net
  // The relay delays spread the travelling wave over one 50-tick period.
  const node = (id, label, x, y, options = {}) => neurons.push({
    ...neuronDefaults, id, label, x, y, reset_mode: 'reset', ...options,
  })
  const edge = (source, target, delay) =>
    synapses.push({ id: 's' + synapses.length, source, target, kind: 'direct', weight: 1.1, delay })
  node('rhythm', 'Ритм', 0, headCenter, { bias: 1, refractory: 49 })
  for (const side of sides) {
    const left = side === 'left', relay = 'relay_' + side
    node(relay, left ? 'Волна Л' : 'Волна П', left ? -1825 : 1825, noseY + .282 * profileLength)
    edge('rhythm', relay, left ? 1 : 26)
    muscles.forEach((s, i) => edge(relay, 'motor' + i + '_' + side, 1 + Math.round(i * 50 / muscles.length)))
  }
  return net
}
