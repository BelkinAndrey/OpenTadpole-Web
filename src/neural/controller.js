import { skinPoint } from '../sim/tadpole.js'
import { Network } from './network.js'
import { sides, muscles, proprioceptors } from './anatomy.js'
import { readSkin } from './touch.js'

const unit = x => Math.max(0, Math.min(1, x))

// Sample the deformed midline, so a passive bend or a mouse gesture is
// sensed even if all motor neurons are silent.
function bend(mesh, s) {
  const a = skinPoint(mesh, s - .09), b = skinPoint(mesh, s), c = skinPoint(mesh, s + .09)
  const u = b.x - a.x, v = b.y - a.y, w = c.x - b.x, h = c.y - b.y
  return Math.atan2(u * h - v * w, u * w + v * h)
}

export function sense(f, contrast) {
  const b = f.swimmer, smells = b.readReceptors(f, contrast), inputs = {}
  const bends = proprioceptors.map(s => bend(b.mesh, s))
  inputs.hunger = unit(f.habitat.vitals.hunger / 100)
  inputs.fatigue = unit(f.habitat.vitals.fatigue / 100)
  readSkin(f, inputs)
  for (const side of sides) {
    const sign = side === 'left' ? 1 : -1
    inputs['food_' + side] = smells[side].response.food
    inputs['threat_' + side] = smells[side].response.threat
    bends.forEach((angle, i) => { inputs['bend' + i + '_' + side] = unit(sign * angle / .55) })
  }
  return inputs
}

export class Controller {
  constructor(topology) {
    this.net = new Network(topology)
    this.inputs = {}
    this.tension = {}
    this.excitation = {}
    this.curl = 0
    for (const side of sides) for (let i = 0; i < muscles.length; i++) {
      const key = 'motor' + i + '_' + side
      this.tension[key] = this.excitation[key] = 0
    }
  }

  step(f, contrast) {
    const { net, tension, excitation } = this
    this.inputs = sense(f, contrast)
    f.habitat.snoutTouch = false
    f.taps?.clear()
    for (const [id, value] of Object.entries(this.inputs)) net.inject(id, value)
    const spikes = net.step()
    // Two first-order filters give each spike a finite rise and decay.
    let left = 0, right = 0
    for (const key in tension) {
      const fired = spikes[net.index.get(key)]
      if (fired) {
        if (key.endsWith('_left')) left++
        else right++
      }
      excitation[key] = fired ? 1 : excitation[key] * .88
      tension[key] += .12 * (excitation[key] - tension[key])
    }
    // A synchronous volley recruits a sustained bend. A travelling wave
    // activates one muscle per tick and leaves this mode at rest.
    const recruitment = Math.max(0, left - 1) - Math.max(0, right - 1)
    this.curl = Math.max(-2, Math.min(2, this.curl * .94 + .38 * recruitment))
  }

  drive() {
    // The first spatial harmonic drives the two travelling-wave modes,
    // the mean imbalance drives curvature. Normalize by muscle count.
    let x = 0, y = 0, bias = 0, work = 0
    const levels = { left: 0, right: 0 }
    const pairs = muscles.length
    for (let i = 0; i < pairs; i++) {
      const l = unit(2.5 * this.tension['motor' + i + '_left'])
      const r = unit(2.5 * this.tension['motor' + i + '_right'])
      levels.left += l / pairs
      levels.right += r / pairs
      const phase = i * Math.PI * 2 / pairs
      x += (l - r) * Math.cos(phase) / pairs
      y += (l - r) * Math.sin(phase) / pairs
      bias += (l - r) / pairs
      work += (l + r) / pairs
    }
    const gain = Math.min(2.46, 1.32 / Math.max(.01, Math.hypot(x, y)))
    const bend = Math.max(-2.2, Math.min(2.2, bias * .66 + this.curl))
    return { target: [gain * x, gain * y, bend], effort: work < .0067 ? 0 : work / .8, levels }
  }
}
