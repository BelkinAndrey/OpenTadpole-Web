import test from 'node:test'
import assert from 'node:assert/strict'
import { Fluid } from '../src/sim/fluid.js'
import { fixedStep } from '../src/sim/fields.js'
import { habitatDefaults, initialVitals } from '../src/sim/habitat.js'
import { skinPoint, swimDefaults } from '../src/sim/tadpole.js'
import { sourceRadius } from '../src/sim/scents.js'
import { Lab } from '../src/neural/lab.js'
import { readSettings } from '../src/sim/settings.js'

const idle = { ...swimDefaults, amplitude: 0 }
const advance = (f, steps, controls = idle) => {
  for (let i = 0; i < steps; i++) f.habitat.step(fixedStep, controls)
}
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, a + ' != ' + b)
const place = (f, type, x, y) => f.edit({ kind: 'source', type, x, y })
const count = (f, type) => f.scents.sources.filter(p => p.type === type).length

test('hunger follows simulation time, fatigue follows tail effort, drifting and holding allow rest', () => {
  const f = new Fluid(32, 18)
  const v = f.habitat.vitals
  assert.deepEqual(v, initialVitals)
  advance(f, 300, swimDefaults)
  near(v.hunger, 100 / 12)
  near(v.fatigue, 10)
  advance(f, 60, { ...swimDefaults, frequency: 4 })
  near(v.fatigue, 14)
  f.swimmer.vx = 2
  advance(f, 60, { ...swimDefaults, frequency: 0 })
  near(v.fatigue, 9)
  f.edit({ kind: 'hold' })
  advance(f, 60, swimDefaults)
  near(v.fatigue, 4)
  f.edit({ kind: 'release' })
  advance(f, 60)
  assert.equal(v.fatigue, 0)
  advance(f, 3600, swimDefaults)
  assert.equal(v.hunger, 100)
  assert.equal(v.fatigue, 100)
  near(v.health, 100 - .5 * (9 + 10)) // 9 seconds hungry, 10 exhausted
})

test('all three rates can change live, including zero, without restarting the aquarium', () => {
  const lab = new Lab({ ...swimDefaults, maxFood: 0, threatCount: 0, manual: true, tempo: 2 })
  const v = lab.fluid.habitat.vitals
  lab.configure({ hungerRate: 3, fatigueRate: 4.5, recoveryRate: 1.5 })
  const saved = readSettings(JSON.parse(JSON.stringify(lab.settings)))
  assert.equal(saved.hungerRate, 3)
  assert.equal(saved.fatigueRate, 4.5)
  assert.equal(saved.recoveryRate, 1.5)
  lab.sync(0)
  lab.sync(100)
  near(v.hunger, .6)
  near(v.fatigue, .9)
  lab.configure({ hungerRate: 0, frequency: 0 })
  lab.sync(200)
  near(v.hunger, .6)
  near(v.fatigue, .6)
  lab.configure({ recoveryRate: 0, fatigueRate: 0 })
  lab.sync(300)
  near(v.fatigue, .6)
  lab.configure({ frequency: 2 })
  lab.sync(400)
  near(v.fatigue, .6)
  lab.handle('reset')
  assert.deepEqual(lab.fluid.habitat.vitals, initialVitals)
  assert.equal(lab.fluid.habitat.config.hungerRate, 0)
})

test('health drains only for time at each limit and recovers on feeding, capped at 100', () => {
  const f = new Fluid(32, 18, { hungerRate: 2, fatigueRate: 4, recoveryRate: 10 })
  const h = f.habitat, v = h.vitals, b = f.swimmer
  const eat = () => place(f, 'food', b.mesh[0], b.mesh[1])
  Object.assign(v, { health: 90, hunger: 99, fatigue: 97 })
  h.step(1, { effort: 1 })
  near(v.health, 90 - (.5 + .25) * .5)
  advance(f, 60, swimDefaults)
  near(v.health, 88.625)
  advance(f, 60)
  near(v.health, 88.125)
  near(v.fatigue, 90)
  const tail = skinPoint(b.mesh, .85)
  place(f, 'food', tail.x, tail.y)
  near(v.health, 88.125)
  eat()
  near(v.health, 93.125)
  assert.equal(v.hunger, 0)
  advance(f, 60)
  near(v.health, 93.125)
  eat()
  eat()
  assert.equal(v.health, 100)
})

test('exhaustion alone costs health, pause freezes the loss and health never falls below zero', () => {
  const lab = new Lab({ maxFood: 0, threatCount: 0, recoveryRate: 0, hungerRate: 0 })
  const v = lab.fluid.habitat.vitals
  v.fatigue = 100
  lab.handle('pause', {paused:true})
  lab.sync(0)
  lab.sync(100)
  assert.equal(v.health, 100)
  lab.handle('pause', {paused:false})
  lab.advance(300)
  near(v.health, 99.5)
  v.health = .01
  lab.advance(30)
  assert.equal(v.health, 0)
})

test('only snout contact resets hunger, including a fast manual drag at frozen simulation time', () => {
  const f = new Fluid(32, 18), b = f.swimmer
  advance(f, 120)
  const before = f.habitat.vitals.hunger
  const tail = skinPoint(b.mesh, .85)
  place(f, 'food', tail.x, tail.y)
  place(f, 'food', tail.x, tail.y)
  assert.equal(f.habitat.vitals.hunger, before)
  place(f, 'food', b.mesh[0] + 2, b.mesh[1])
  f.edit({ kind: 'move', dx: 4, dy: 0 })
  assert.equal(f.habitat.vitals.hunger, 0)
  assert.equal(f.scents.sources.length, 0)
  assert.equal(f.elapsed, 0)
  f.step(fixedStep, .01, idle)
  assert.ok(f.habitat.vitals.hunger > 0)
})

test('threats damage the entire silhouette, with a one second cooldown and a zero floor', () => {
  const f = new Fluid(32, 18, { threatSpeed: 0, respawnTime: 60 })
  const { vitals } = f.habitat, b = f.swimmer
  const tail = skinPoint(b.mesh, .93)
  place(f, 'threat', tail.x, tail.y + 1)
  assert.equal(vitals.health, 100)
  place(f, 'threat', tail.x, tail.y)
  assert.equal(vitals.health, 90)
  place(f, 'threat', b.x, b.y)
  assert.equal(vitals.health, 90)
  advance(f, 59)
  assert.equal(vitals.health, 90)
  advance(f, 1)
  assert.equal(vitals.health, 80)
  advance(f, 600)
  assert.equal(vitals.health, 0)
})

test('food reappears one item at a time without banking refills at capacity', () => {
  const f = new Fluid(32, 18, { maxFood: 2, foodRate: .5 })
  assert.equal(count(f, 'food'), 2)
  advance(f, 360)
  const point = f.scents.sources[0]
  place(f, 'food', point.x, point.y)
  advance(f, 119)
  assert.equal(count(f, 'food'), 1)
  advance(f, 1)
  assert.equal(count(f, 'food'), 2)
  f.edit({ kind: 'clearSources' })
  f.habitat.configure({ foodRate: 0 })
  advance(f, 360)
  assert.equal(count(f, 'food'), 0)
  f.habitat.configure({ foodRate: 2 })
  advance(f, 30)
  assert.equal(count(f, 'food'), 1)
  advance(f, 300)
  assert.equal(count(f, 'food'), 2)
})

test('chase uses the selected speed, stops even at close range and waits for relocation', () => {
  const f = new Fluid(32, 18, { chaseRadius: 2, chaseDuration: .5, threatSpeed: 3, respawnTime: 1 })
  const b = f.swimmer
  place(f, 'threat', b.mesh[0] + 3, b.y)
  const point = f.scents.sources[0], start = point.x
  advance(f, 15)
  assert.equal(point.x, start)
  f.edit({ kind: 'move', dx: 2, dy: 0 })
  advance(f, 15)
  assert.equal(point.phase, 'chasing')
  near(point.x, start - .75)
  f.habitat.configure({ threatSpeed: 2 })
  advance(f, 15)
  near(point.x, start - 1.25)
  assert.equal(point.phase, 'resting')
  const stopped = point.x
  advance(f, 59)
  assert.equal(point.x, stopped)
  assert.equal(f.scents.sources[0], point)
  advance(f, 1)
  const [next] = f.scents.sources
  assert.equal(count(f, 'threat'), 1)
  assert.ok(Math.hypot(next.x - point.x, next.y - point.y) >= 2)
  assert.equal(b.touchesBody(next.x, next.y, sourceRadius), false)
})

test('idle threats change position and cleared threats return after the configured delay', () => {
  const f = new Fluid(32, 18, { threatCount: 2, respawnTime: 1, threatSpeed: 0 })
  const original = [...f.scents.sources]
  advance(f, 60)
  assert.equal(count(f, 'threat'), 2)
  assert.ok(original.every(p => !f.scents.sources.includes(p)))
  f.edit({ kind: 'clearSources' })
  advance(f, 59)
  assert.equal(count(f, 'threat'), 0)
  advance(f, 1)
  assert.equal(count(f, 'threat'), 2)
})

test('settings resize the existing scene, preserve vitals and keep manual tools usable at the cap', () => {
  const f = new Fluid(15, 15, habitatDefaults)
  advance(f, 1)
  const before = { ...f.habitat.vitals }
  f.habitat.configure({ maxFood: 50, threatCount: 20 })
  assert.equal(count(f, 'food'), 50)
  assert.equal(count(f, 'threat'), 20)
  for (const p of f.scents.sources) {
    assert.ok(p.x > 0 && p.x < 15 && p.y > 0 && p.y < 15)
    assert.equal(f.swimmer.touchesBody(p.x, p.y, sourceRadius), false)
  }
  f.habitat.configure({ maxFood: 1, threatCount: 1 })
  place(f, 'food', .1, .1)
  place(f, 'threat', .1, 14.9)
  assert.equal(count(f, 'food'), 1)
  assert.equal(count(f, 'threat'), 1)
  assert.deepEqual(f.scents.sources.map(p => p.y), [.1, 14.9])
  f.habitat.configure({ maxFood: 0, threatCount: 0 })
  assert.equal(f.scents.sources.length, 0)
  assert.deepEqual(f.habitat.vitals, before)
  place(f, 'food', 1, 1)
  place(f, 'threat', 2, 1)
  assert.equal(f.scents.sources.length, 2)
})
