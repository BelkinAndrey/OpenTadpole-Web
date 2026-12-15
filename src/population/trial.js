import { Lab } from '../neural/lab.js'
import { randomStream } from '../neural/network.js'
import { synthesize } from '../genetics/genome.js'

// A trial has its own water, clock, random stream and neural state. The speed
// limit only governs wall time, never the number or duration of physics steps.
export class Trial {
  constructor({ genome, settings, metric, seconds, seed, speed }) {
    if (!['life','food'].includes(metric) || !Number.isInteger(seconds) || seconds < 1 || seconds > 3600 ||
        !Number.isInteger(seed) || ![0,1,5,10,20].includes(speed)) throw Error('Проверьте параметры испытания')
    this.lab = new Lab({ ...settings, manual: false }, synthesize(genome).net, randomStream(seed))
    this.metric = metric
    this.limit = seconds * 60
    this.frames = 0
    this.speed = speed
  }
  get done() {
    return this.frames >= this.limit || this.lab.fluid.habitat.vitals.health <= 0
  }
  advance(count) {
    for (let i=0; i<count && !this.done; i++) {
      this.lab.advance(5)
      this.frames++
    }
    const { vitals, meals } = this.lab.fluid.habitat
    const elapsed = this.frames / 60
    return { done: this.done, elapsed, meals, health:vitals.health,
      fitness: this.metric === 'food' ? meals : elapsed, pose: this.lab.fluid.swimmer.q.slice() }
  }
}

export function runTrial(data, report) {
  try {
    const trial = new Trial(data)
    const start = performance.now()
    let last = start
    const step = () => {
      try {
        const now = performance.now()
        const target = trial.speed ? Math.floor((now-start)*.06*trial.speed) : trial.limit
        // At maximum speed, work in short batches so cancellation and progress
        // updates remain responsive even for very large neural circuits.
        while (!trial.done && trial.frames < target && performance.now()-now < 65)
          trial.advance(Math.min(6, target-trial.frames))
        if (trial.done || performance.now()-last >= 95) {
          report(trial.advance(0))
          last = performance.now()
        }
        if (!trial.done) setTimeout(step, trial.frames>=target ? 12 : 0)
      } catch (e) { report({error:e.message}) }
    }
    report(trial.advance(0))
    step()
  } catch (e) { report({error:e.message}) }
}
