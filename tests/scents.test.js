import test from 'node:test'
import assert from 'node:assert/strict'
import { Fluid } from '../src/sim/fluid.js'
import { fixedStep } from '../src/sim/fields.js'
import { maxDiffusion, scentResponse } from '../src/sim/scents.js'
import { skinPoint } from '../src/sim/tadpole.js'

const place = (f, type, x, y) => f.edit({ kind: 'source', type, x, y })
const index = (f, i, j, channel = 0) => 2 * (j * f.nx + i) + channel

test('both receptors interpolate independent concentration gradients and follow head orientation', () => {
  const f = new Fluid(32, 18), b = f.swimmer
  for (let j = 0; j < f.ny; j++) for (let i = 0; i < f.nx; i++) {
    const x = (i + .5) * f.dx, y = (j + .5) * f.dy
    f.scents.values[index(f, i, j)] = .01 * x + .02 * y
    f.scents.values[index(f, i, j, 1)] = .03 * x - .01 * y
  }
  for (const angle of [Math.PI, Math.PI / 2, 0, -.77]) {
    b.angle = angle
    b.updateWorld()
    const { left, right } = b.readReceptors(f)
    const nose = skinPoint(b.mesh, 0), axis = skinPoint(b.mesh, .1)
    for (const [point, sign] of [[left, 1], [right, -1]]) {
      const cross = (axis.x - nose.x) * (point.y - nose.y) - (axis.y - nose.y) * (point.x - nose.x)
      assert.ok(sign * cross > 0)
      assert.ok(Math.hypot(nose.x - point.x, nose.y - point.y) < .5)
      assert.ok(Math.abs(point.food - (.01 * point.x + .02 * point.y)) < 1e-6)
      assert.ok(Math.abs(point.threat - (.03 * point.x - .01 * point.y)) < 1e-6)
    }
  }
})

test('contrast separates similar signals without changing concentrations, mean or direction', () => {
  const f = new Fluid(32, 18), b = f.swimmer
  b.angle = Math.PI
  b.updateWorld()
  b.edit({ kind: 'move', dx: 0, dy: 9 - b.mesh[1] })
  place(f, 'food', b.mesh[0] + 2, 8.5)
  place(f, 'threat', b.mesh[0] + 2, 9.5)
  for (let n = 0; n < 180; n++) f.scents.step(f, fixedStep)
  const base = b.readReceptors(f, 1)
  const normal = b.readReceptors(f)
  const high = b.readReceptors(f, 10)
  for (const odor of ['food', 'threat']) {
    const gap = pair => pair.left.response[odor] - pair.right.response[odor]
    const sum = pair => pair.left.response[odor] + pair.right.response[odor]
    const sign = odor === 'food' ? 1 : -1
    assert.ok(sign * gap(base) > 0)
    assert.ok(sign * gap(normal) > sign * gap(base))
    assert.ok(sign * gap(high) > sign * gap(normal))
    assert.ok(Math.abs(sum(base) - sum(high)) < 1e-12)
    for (const side of ['left', 'right']) {
      assert.equal(base[side].response[odor], scentResponse(base[side][odor]))
      assert.equal(high[side][odor], base[side][odor])
      assert.ok(high[side].response[odor] >= 0 && high[side].response[odor] <= 1)
    }
  }
})

test('a centred source and an absent scent give no false steering cue at maximum contrast', () => {
  const f = new Fluid(32, 18), b = f.swimmer
  b.angle = Math.PI
  b.updateWorld()
  b.edit({ kind: 'move', dx: 0, dy: 9 - b.mesh[1] })
  place(f, 'food', b.mesh[0] + 2, 9)
  for (let n = 0; n < 120; n++) f.scents.step(f, fixedStep)
  const { left, right } = b.readReceptors(f, 10)
  assert.ok(left.response.food > 0)
  assert.ok(Math.abs(left.response.food - right.response.food) < 1e-12)
  assert.equal(left.response.threat, 0)
  assert.equal(right.response.threat, 0)
})

test('receptors sense residual plumes without sources and clear immediately with the water', () => {
  const f = new Fluid(32, 18), b = f.swimmer
  b.angle = Math.PI
  b.updateWorld()
  const placeBoth = () => {
    place(f, 'food', b.mesh[0], b.mesh[1] - 1)
    place(f, 'threat', b.mesh[0], b.mesh[1] + 1)
  }
  placeBoth()
  assert.equal(b.readReceptors(f).left.food, 0)
  for (let n = 0; n < 60; n++) f.scents.step(f, fixedStep)
  placeBoth()
  assert.equal(f.scents.sources.length, 0)
  const { left, right } = b.readReceptors(f)
  assert.ok(left.food > right.food && right.food > 0)
  assert.ok(right.threat > left.threat && left.threat > 0)
  assert.ok(scentResponse(left.food) > scentResponse(right.food))
  f.edit({ kind: 'clearSources' })
  for (const p of Object.values(b.readReceptors(f))) {
    assert.equal(p.food, 0)
    assert.equal(p.threat, 0)
  }
})

test('only the snout removes food, including after a turn and during a paused drag', () => {
  const f = new Fluid(32, 18)
  f.edit({ kind: 'rotate', delta: Math.PI / 2 - f.swimmer.angle })
  const { mesh } = f.swimmer
  for (const s of [1, .2, .14]) {
    const p = skinPoint(mesh, s)
    place(f, 'food', p.x, p.y)
  }
  const nose = skinPoint(mesh, 0), lip = skinPoint(mesh, .03, -1)
  place(f, 'food', nose.x, nose.y)
  place(f, 'food', lip.x, lip.y)
  assert.equal(f.scents.sources.length, 3)
  place(f, 'threat', nose.x, nose.y)
  place(f, 'food', nose.x, nose.y - 2)
  f.edit({ kind: 'move', dx: 0, dy: -4 })
  assert.deepEqual(f.scents.sources.map(p => p.type), ['food', 'food', 'food', 'threat'])
  assert.equal(f.elapsed, 0)
  assert.equal(f.scents.active, false)
})

test('food disappears during a batch of swimming steps, leaving a fading scent', () => {
  const f = new Fluid(32, 18)
  place(f, 'food', 15, 9)
  place(f, 'threat', 16, 9)
  for (let i = 0; i < 120; i++) f.step(fixedStep, .01)
  assert.deepEqual(f.scents.sources.map(p => p.type), ['threat'])
  assert.equal(f.scents.sources[0].phase, 'chasing')
  assert.ok(f.scents.sources[0].x < 16)
  assert.ok(f.scents.values.some((v, k) => k % 2 === 0 && v > 0))
  f.edit({ kind: 'clearSources' })
  assert.equal(f.scents.sources.length, 0)
  assert.ok(f.scents.values.every(v => v === 0))
})

test('still water produces independent, symmetric gradients that weaken with distance', () => {
  const f = new Fluid(32, 18)
  const x = 30, y = 40
  for (const [type, i] of [['food', x], ['threat', x + 8]])
    place(f, type, (i + .5) * f.dx, (y + .5) * f.dy)
  for (let n = 0; n < 80; n++) f.scents.step(f, fixedStep)
  const field = f.scents.values
  for (let d = 0; d < 12; d++) {
    const food = field[index(f, x + d, y)]
    const threat = field[index(f, x + 8 - d, y, 1)]
    assert.ok(food > field[index(f, x + d + 1, y)])
    assert.ok(Math.abs(food - field[index(f, x, y - d)]) < 1e-6)
    assert.ok(Math.abs(food - threat) < 1e-6)
  }
})

test('strength scales both sources and zero lets the existing scent fade without removing points', () => {
  const f = new Fluid(32, 18)
  place(f, 'food', 5, 6)
  place(f, 'threat', 24, 12)
  const mass = channel => f.scents.values.reduce((sum, v, k) => sum + (k % 2 === channel ? v : 0), 0)
  f.step(fixedStep, .01, undefined, 0, 0)
  assert.equal(f.scents.active, false)
  f.step(fixedStep, .01)
  const baseline = [mass(0), mass(1)]
  assert.ok(baseline.every(v => v > 0))
  f.scents.clearField()
  f.step(fixedStep, .01, undefined, 0, 3)
  for (const c of [0, 1]) assert.ok(Math.abs(mass(c) / baseline[c] - 3) < 1e-6)
  f.scents.step(f, fixedStep, .6, 0)
  for (const c of [0, 1]) assert.ok(mass(c) > 0 && mass(c) < 3 * baseline[c])
  f.scents.values.fill(1e-8)
  f.scents.step(f, fixedStep, .6, 0)
  assert.equal(f.scents.active, false)
  assert.equal(f.scents.sources.length, 2)
  f.scents.step(f, fixedStep, .6, .5)
  for (const c of [0, 1]) assert.ok(Math.abs(mass(c) / baseline[c] - .5) < 1e-6)
})

test('flow advects residual scent after removal even with diffusion turned off', () => {
  const f = new Fluid(32, 18)
  const x = 40, y = 32
  const toggle = () => place(f, 'food', (x + .5) * f.dx, (y + .5) * f.dy)
  toggle()
  f.scents.step(f, fixedStep, 0)
  toggle()
  assert.equal(f.scents.sources.length, 0)
  const start = f.scents.values[index(f, x, y)]
  f.u.fill(f.dx / fixedStep)
  for (let n = 0; n < 10; n++) f.scents.step(f, fixedStep, 0)
  const downstream = f.scents.values[index(f, x + 10, y)]
  assert.ok(downstream > .9 * start && downstream < start)
  assert.ok(f.scents.values[index(f, x, y)] < 1e-6)
  assert.ok(f.scents.values.every((v, k) => k % 2 === 0 || v === 0))
})

test('a scent pulse spreads by 2 D t in variance along each axis up to 10 cm²/s', () => {
  for (const diffusion of [2, 5, 10]) {
    const f = new Fluid(32, 18)
    const x = 70, y = 40
    for (const c of [0, 1]) f.scents.values[index(f, x, y, c)] = 1
    f.scents.active = true
    for (let n = 0; n < 6; n++) f.scents.step(f, fixedStep, diffusion)
    const expected = 2 * diffusion * 6 * fixedStep
    let total = 0, varianceX = 0, varianceY = 0
    for (let j = 0; j < f.ny; j++) for (let i = 0; i < f.nx; i++) {
      const k = index(f, i, j), value = f.scents.values[k]
      assert.equal(value, f.scents.values[k + 1])
      total += value
      varianceX += value * ((i - x) * f.dx) ** 2
      varianceY += value * ((j - y) * f.dy) ** 2
    }
    assert.ok(Math.abs(varianceX / total - expected) < .001)
    assert.ok(Math.abs(varianceY / total - expected) < .001)
  }
})

test('maximum diffusion stays stable at walls and loses only the prescribed decay', () => {
  const f = new Fluid(15, 15)
  place(f, 'threat', 0, 0)
  f.scents.step(f, fixedStep, maxDiffusion)
  place(f, 'threat', 0, 0)
  const total = () => f.scents.values.reduce((a, v) => a + v, 0)
  const initial = total()
  for (let n = 0; n < 60; n++) f.scents.step(f, fixedStep, maxDiffusion)
  assert.ok(f.scents.values.every(v => Number.isFinite(v) && v >= 0))
  assert.ok(Math.abs(total() / initial - Math.exp(-.16)) < 1e-5)
})
