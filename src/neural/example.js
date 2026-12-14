import { createTopology, muscles, neuronDefaults, sides, stations } from './anatomy.js'
import { skinSites } from './touch.js'

export function createForager() {
  return buildForager(true)
}

// Only replace the exact old factory graph. A renamed or repositioned
// neuron also counts as a user edit, even if the circuit is unchanged.
export function isOriginalForager(graph) {
  return graph?.example === 'forager' && graph.neurons.length === 62 &&
    JSON.stringify(graph) === JSON.stringify(buildForager(false))
}

// An ordinary editable graph. All behaviour goes through the same delayed
// synapses, receptor currents and muscle contractions as a hand-built circuit.
function buildForager(includeEscape) {
  const net = createTopology(false)
  net.example = 'forager'
  const cell = (id, label, x, y, params = {}) => {
    net.neurons.push({ ...neuronDefaults, id, label, x, y, leak: 1, v_min: 0,
      refractory: 0, reset_mode: 'reset', ...params })
  }
  const link = (source, target, weight, delay = 1, kind = 'direct') =>
    net.synapses.push({ id: 'reflex_' + net.synapses.length, source, target, weight, delay, kind })

  for (const n of net.neurons) {
    if (n.id.startsWith('skin')) Object.assign(n, { threshold: .95, leak: 1, refractory: 12 })
    if (n.id.startsWith('food_')) Object.assign(n, { threshold: 1.4, leak: .004, refractory: 0 })
    if (n.id.startsWith('threat_')) Object.assign(n, { threshold: .00025, leak: .02, refractory: 0, v_min: -1 })
    if (n.id === 'fatigue') Object.assign(n, { threshold: .5, leak: 1, refractory: 49 })
  }
  cell('rest', 'Отдых', 0, -25800, { refractory: 499, mod_tau_exc: .75 })
  link('fatigue', 'rest', 1.2)

  for (const side of sides) {
    const left = side === 'left', sign = left ? -1 : 1, suffix = left ? ' Л' : ' П'
    const opposite = left ? 'right' : 'left'
    const pace = 'pace_' + side, wave = 'wave_' + side, turn = 'turn_' + side
    const seek = 'seek_' + side, flee = 'flee_' + side, dodge = 'dodge_' + side

    // Two mutually inhibiting pairs. A small difference in tonic currents
    // breaks symmetry. The relay resets the opposing ramp after each beat.
    cell(pace, 'Ритм' + suffix, sign * 1800, -22900,
      { leak: 0, bias: left ? .044 : .042, refractory: 32 })
    cell(wave, 'Волна' + suffix, sign * 1800, -18400, { leak: .16, v_min: -2, mod_tau_exc: 3 })
    link(pace, 'pace_' + opposite, -.55)
    link(pace, wave, 1.4)
    link(wave, 'wave_' + opposite, -2)
    link(wave, 'pace_' + opposite, -2)
    link('rest', wave, -10, 1, 'mod_exc')
    muscles.forEach((s, i) => link(wave, 'motor' + i + '_' + side, 1.1, 1 + Math.round(i * 50 / muscles.length)))

    // Bilateral spike-rate differences turn toward food and away from danger.
    // Hunger amplifies both halves of the comparison equally.
    cell(seek, 'Поиск' + suffix, sign * 1880, -30500,
      { leak: .055, v_min: -1, refractory: 12, mod_tau_exc: .45, mod_tau_inh: .45 })
    link('food_' + side, seek, .64)
    link('food_' + opposite, seek, -.64)
    link('hunger', seek, .08, 1, 'mod_exc')
    link('hunger', seek, .08, 1, 'mod_inh')
    link('rest', seek, -3, 1, 'mod_exc')

    cell(flee, 'Уход' + suffix, sign * 4550, -32100, { refractory: 450, mod_tau_exc: 2 })
    // Both receptors receive the same inhibitory current after a spike.
    // Simultaneous spikes cancel at the comparator.
    link('threat_' + side, 'threat_' + side, -2)
    link('threat_' + side, 'threat_' + opposite, -2)
    link('threat_' + opposite, flee, 1.1)
    link('threat_' + side, flee, -1.1)
    link(flee, 'flee_' + opposite, -1, 1, 'mod_exc')
    link(flee, 'seek_' + opposite, -1, 1, 'mod_exc')
    link(flee, 'seek_' + side, -1, 1, 'mod_exc')
    link(flee, dodge, 22)

    // A brief contact produces a longer burst. The nose breaks a head-on tie.
    cell(dodge, 'Касание' + suffix, sign * 4900, -24400,
      { leak: .012, bias: -.04, refractory: 9, reset_mode: 'retain' })
    stations.forEach((s, i) => link('skin' + i + '_' + opposite, dodge, 11))
    if (left) link('skin_nose', dodge, 12)
    link(dodge, 'dodge_' + opposite, -12)
    cell(turn, 'Поворот' + suffix, sign * 3900, -20100, { refractory: 6, mod_tau_exc: 1.6 })
    link('rest', turn, -10, 1, 'mod_exc')
    link(flee, 'rest', -1, 1, 'mod_exc')
    link(seek, turn, 1.1)
    link(flee, turn, 1.1)
    link(dodge, turn, 1.1)
    for (const i of [3, 4, 5, 6]) link(turn, 'motor' + i + '_' + side, 1.1)
  }
  if (!includeEscape) return net

  // Two contacts within 100 ms, or three spikes from one held receptor
  // (130 ms apart). A single tap still goes through the normal dodge path.
  cell('escape', 'Зажат', 0, -34300, { leak: .038, refractory: 630 })
  for (const site of skinSites) link(site.id, 'escape', .6)

  // Retained potentials count down one unit per tick. Suspend normal
  // swimming while the reverse waves run, without stopping the oscillator.
  const timer = { leak: 0, bias: -1, reset_mode: 'retain' }
  cell('brake', 'Торможение', 0, -28200, timer)
  link('escape', 'brake', 216)
  for (const side of sides) {
    const left = side === 'left', sign = left ? -1 : 1, suffix = left ? ' Л' : ' П'
    const opposite = left ? 'right' : 'left'
    const choice = 'exit_' + side, reverse = 'reverse_' + side
    const echo = 'boost_' + side, pivot = 'pivot_' + side
    for (const path of ['wave', 'turn', 'dodge']) link('brake', path + '_' + side, -100)

    // Sample the contact that crossed the threshold, aligned with the
    // escape spike. Turn away from the loaded side, breaking ties to the right.
    cell(choice, 'Выход' + suffix, sign * 3220, -34300)
    link('escape', choice, left ? .925 : 1.075)
    stations.forEach((s, i) => {
      link('skin' + i + '_' + side, choice, -.15, 2)
      link('skin' + i + '_' + opposite, choice, .15, 2)
    })

    // Four paired strokes at 2 Hz. Start at the tip, drive the opposite
    // side half a cycle later and reinforce each contraction after 50 ms.
    cell(reverse, 'Назад' + suffix, sign * 1750, -15900, { ...timer, refractory: 49 })
    cell(echo, 'Усиление' + suffix, sign * 1430, -13500)
    link(choice, 'reverse_' + opposite, 200)
    link(choice, reverse, 200, 26)
    link(reverse, echo, 1.1, 5)
    muscles.forEach((s, i) => {
      const delay = 1 + Math.round((muscles.length - 1 - i) * 50 / muscles.length)
      const motor = 'motor' + i + '_' + side
      link(reverse, motor, 1.1, delay)
      link(echo, motor, 1.1, delay)
    })

    // Begin curling on the last stroke and keep turning as forward drive returns.
    cell(pivot, 'Разворот' + suffix, sign * 3960, -17700, { ...timer, refractory: 6 })
    link(choice, pivot, 400, 189)
    for (const i of [3, 4, 5, 6]) link(pivot, 'motor' + i + '_' + side, 1.1)
  }
  return net
}
