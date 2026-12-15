import { Fluid } from '../sim/fluid.js'
import { fixedStep, packField } from '../sim/fields.js'
import { readSettings } from '../sim/settings.js'
import { habitatDefaults } from '../sim/habitat.js'
import { Controller, sense } from './controller.js'
import { setFinger } from './touch.js'
import { createTopology, bindings } from './anatomy.js'
import { upgradeTopology, validateTopology } from './topology.js'

function circuit(net) {
  // A move, a label edit or a frame must not interrupt a wave in flight.
  return JSON.stringify([net.neurons.map(({x,y,label,rgb,...n}) => n),
    net.synapses, net.ganglia.map(g => [g.id,g.members])])
}

export class Lab {
  constructor(settings, topology = createTopology(), random) {
    this.random = random
    this.settings = readSettings(settings || {})
    this.project = { revision: 1, topology: validateTopology(upgradeTopology(topology)), bindings }
    this.paused = false
    this.session = 0
    this.version = 0
    this.reset()
  }

  reset() {
    this.fluid = new Fluid(this.settings.width, this.settings.height, this.settings, this.random)
    this.controller = new Controller(this.project.topology)
    this.time = 0
    this.balance = 0
    this.session++
    this.version++
    this.frameId = 0
  }

  setTopology(topology, revision) {
    if (revision !== this.project.revision)
      throw new Error('В другой вкладке уже изменили сеть. Обновите редактор.')
    topology = validateTopology(upgradeTopology(topology))
    if (circuit(topology) !== circuit(this.project.topology)) {
      this.controller = new Controller(topology)
      this.controller.net.tick = Math.floor(this.time / 3)
      this.version++
    }
    this.project = { topology, revision: revision + 1, bindings }
  }

  configure(patch) {
    const next = readSettings({ ...this.settings, ...patch })
    const resize = next.width !== this.settings.width || next.height !== this.settings.height
    this.settings = next
    if (resize) this.reset()
    else {
      this.fluid.habitat.configure(Object.fromEntries(Object.keys(habitatDefaults).map(k => [k, next[k]])))
      this.frameId++
    }
    this.version++
  }

  // The common 300 Hz time base exactly represents 10 ms neural ticks
  // and 1/60 s physics steps. On coincident ticks, sensation precedes motion.
  advance(units) {
    const f = this.fluid, o = this.settings, c = this.controller
    for (let i = 0; i < units; i++) {
      this.time++
      if (this.time % 3 === 0) c.step(f, o.receptorContrast)
      if (this.time % 5 === 0) {
        f.step(fixedStep, o.viscosity, o.manual ? o : c.drive(), o.diffusion, o.scentStrength / 100)
        this.frameId++
      }
    }
  }

  // Either page may request observations. Advance only by time that has
  // passed since the previous request, regardless of how many tabs are open.
  sync(now) {
    // Drop a held touch when its tab disappears without a pointerup.
    if (this.fluid.finger && now > this.fingerUntil) setFinger(this.fluid, null)
    const dt = Math.min(100, Math.max(0, now - (this.last ?? now)))
    this.last = now
    if (this.paused) return
    this.balance += dt * .3 * this.settings.tempo
    const steps = Math.floor(this.balance)
    this.advance(steps)
    this.balance -= steps
  }

  info() {
    return { version: this.version, session: this.session, revision: this.project.revision,
      example: this.project.topology.example === 'forager',
      paused: this.paused, settings: this.settings, t: this.time / 300, tick: this.controller.net.tick }
  }

  state() {
    const c = this.controller
    return { ...this.info(), inputs: sense(this.fluid, this.settings.receptorContrast), levels: c.drive().levels,
      activity: c.net.activity(), tension: c.tension, history: c.net.history }
  }

  frame({ edits = [], impulses = [], after }) {
    const f = this.fluid
    for (const edit of edits) {
      if (!['source','clearSources','hold','release','move','rotate','bend','finger','fingerUp'].includes(edit.kind))
        throw new Error('Неизвестный инструмент')
      const keys = { move: ['dx','dy'], rotate: ['delta'], bend: ['s','x','y'], source: ['x','y'], finger: ['x','y'] }[edit.kind] || []
      if (keys.some(k => !Number.isFinite(edit[k]) || Math.abs(edit[k]) > 2000)) throw new Error('Проверьте координаты')
      if (edit.kind === 'source' && !['food','threat'].includes(edit.type)) throw new Error('Неизвестный источник')
      if (edit.kind === 'rotate' && Math.abs(edit.delta) > 10) throw new Error('Слишком большой угол')
      if (edit.kind === 'finger' || edit.kind === 'fingerUp') {
        if (edit.radius !== undefined && (!Number.isFinite(edit.radius) || edit.radius <= 0 || edit.radius > 200))
          throw new Error('Проверьте радиус касания')
        this.fingerUntil = (this.last ?? 0) + 800
        const finger = edit.kind === 'finger' ? { x: edit.x, y: edit.y, radius: edit.radius } : null
        setFinger(f, finger, !this.paused || !edit.hover)
      } else f.edit(edit)
    }
    for (const impulse of impulses) {
      if (impulse.length !== 6 || impulse.some(x => !Number.isFinite(x) || Math.abs(x) > 10000) || impulse[4] <= 0)
        throw new Error('Проверьте импульс')
      f.push(...impulse)
    }
    // The cursor is drawn locally. Hovering over a paused tank only changes
    // neural inputs, so the client can reuse its last water and scent fields.
    if (impulses.length || edits.some(e => e.kind !== 'finger' && e.kind !== 'fingerUp')) this.frameId++
    const stamp = this.session + '/' + this.frameId
    // Skin changes are independent of the cached water field, even on pause.
    const meta = { ...this.info(), stamp, levels: this.controller.drive().levels, look: this.project.topology.look }
    if (stamp === after) return { meta }
    const { x, y, vx, vy, mesh } = f.swimmer
    Object.assign(meta, { sources: f.scents.sources, vitals: f.habitat.vitals,
      receptors: f.swimmer.readReceptors(f, this.settings.receptorContrast), x, y,
      speed: Math.hypot(vx, vy), elapsed: f.elapsed, vertices: Array.from(mesh),
      edited: edits.some(e => ['hold','release','move','rotate','bend'].includes(e.kind)) })
    const scent = this.settings.display === 'scent' && f.scents.active ? f.scents.values : null
    return { meta, field: packField(f), scent }
  }

  handle(action, data) {
    switch (action) {
      case 'project': return { ...this.info(), project: this.project }
      case 'state': return this.state()
      case 'pause': this.paused = Boolean(data.paused); this.version++; break
      case 'reset': this.reset(); break
      case 'step':
        this.paused = true
        this.advance(3)
        this.version++
        break
      case 'settings': this.configure(data); break
      case 'topology':
        this.setTopology(data.topology, data.revision)
        return { ...this.info(), project: this.project }
      case 'inject': this.controller.net.inject(data.id, 2); break
      default: throw new Error('Неизвестная команда')
    }
    return this.info()
  }
}
