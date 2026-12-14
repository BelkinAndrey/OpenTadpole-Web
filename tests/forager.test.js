import test from 'node:test'
import assert from 'node:assert/strict'
import { createTopology } from '../src/neural/anatomy.js'
import { createForager, isOriginalForager } from '../src/neural/example.js'
import { Lab } from '../src/neural/lab.js'
import { Network } from '../src/neural/network.js'
import { skinPoint } from '../src/sim/tadpole.js'

function aquarium(settings = {}) {
  const lab = new Lab({ maxFood: 0, threatCount: 0, ...settings }, createForager())
  const b = lab.fluid.swimmer
  b.angle = Math.PI
  b.updateWorld()
  return { lab, b, net: lab.controller.net, x: b.mesh[0], y: b.mesh[1] }
}

const spikes = (net, id) => net.counts[net.index.get(id)]
const beats = net => spikes(net, 'wave_left') + spikes(net, 'wave_right')

test('only the unchanged previous example qualifies for an automatic update', () => {
  const graph = createForager()
  assert.equal(isOriginalForager(graph), false)
  graph.neurons.length = 62
  graph.synapses.length = 84
  assert.ok(isOriginalForager(graph))
  graph.neurons.at(-1).x++
  assert.equal(isOriginalForager(graph), false)
  assert.equal(isOriginalForager(createTopology()), false)
})

test('held skin contact triggers on the third spike, brief taps stay below threshold', () => {
  const net = new Network(createForager())
  for (let t = 1; t <= 30; t++) {
    net.inject('skin1_left', 1)
    net.step()
    assert.equal(spikes(net, 'escape'), t < 28 ? 0 : 1)
  }
  assert.equal(spikes(net, 'exit_right'), 1)
  for (let t = 0; t < 600; t++) net.step()
  for (const side of ['left', 'right']) {
    assert.equal(spikes(net, 'reverse_' + side), 4)
    assert.equal(spikes(net, 'boost_' + side), 4)
  }
  assert.ok(beats(net) > 4)
  assert.equal(spikes(net, 'escape'), 1)
})

test('two nearby skin spikes select one escape direction away from the contact', () => {
  for (const side of ['left', 'right']) {
    const net = new Network(createForager())
    net.inject('skin_nose', 1)
    for (let i = 0; i < 10; i++) net.step()
    net.inject('skin0_' + side, 1)
    for (let i = 0; i < 3; i++) net.step()
    assert.equal(spikes(net, 'escape'), 1)
    assert.equal(spikes(net, 'exit_' + side), 0)
    assert.equal(spikes(net, side === 'left' ? 'exit_right' : 'exit_left'), 1)
  }
})

test('the example backs out of a corner, turns and swims clear of both walls', () => {
  const { lab, b, net } = aquarium()
  b.angle = Math.PI / 4
  b.x = b.y = 0
  b.updateWorld()
  b.confine()
  const start = b.x + b.y
  lab.advance(600)
  assert.equal(spikes(net, 'escape'), 1)
  assert.ok((b.x + b.y - start) / Math.SQRT2 > .8)
  lab.advance(1800)
  assert.ok(b.mesh[0] > 2 && b.mesh[1] > 2)
  assert.ok(b.vx > 0 && b.vy > 0)
})

test('a v3 circuit gains two vital sensors without losing wiring, positions or custom settings', () => {
  const old = createTopology()
  old.format_version = 3
  old.neurons = old.neurons.filter(n => n.id !== 'hunger' && n.id !== 'fatigue')
  old.neurons[0].threshold = 2.5
  const lab = new Lab({}, old)
  const { topology } = lab.project
  assert.deepEqual(topology.neurons.slice(0, old.neurons.length), old.neurons)
  assert.deepEqual(topology.synapses, old.synapses)
  assert.deepEqual(topology.neurons.slice(-2).map(n => n.id), ['hunger','fatigue'])
  Object.assign(lab.fluid.habitat.vitals, { hunger: 70, fatigue: 42 })
  assert.equal(lab.state().inputs.hunger, .7)
  assert.equal(lab.state().inputs.fatigue, .42)
  lab.advance(15)
  for (const id of ['hunger','fatigue']) assert.ok(spikes(lab.controller.net, id))
})

test('the editable four-cell oscillator alternates without sensory input or an external clock neuron', () => {
  const graph = createForager()
  graph.neurons = graph.neurons.filter(n => /^(pace|wave)_/.test(n.id))
  const ids = new Set(graph.neurons.map(n => n.id))
  assert.equal(ids.size, 4)
  graph.synapses = graph.synapses.filter(s => ids.has(s.source) && ids.has(s.target))
  for (const pair of ['pace','wave']) for (const side of ['left','right']) {
    assert.ok(graph.synapses.some(s => s.source === pair+'_'+side && s.target.startsWith(pair+'_')
      && s.target !== s.source && s.weight < 0))
  }
  const net = new Network(graph), times = []
  for (let i=0; i<500; i++) {
    net.step()
    for (const side of ['left','right']) if (net.spikes[net.index.get('wave_'+side)]) {
      assert.equal(side, times.length % 2 ? 'right' : 'left')
      if (times.length) assert.ok(Math.abs(net.tick - times.at(-1) - 25.5) <= .5)
      times.push(net.tick)
    }
  }
  assert.ok(times.length >= 19)
})

const smallTank = { width: 32, height: 18, viscosity: .01, diffusion: .6, scentStrength: 100, receptorContrast: 4 }
for (const [name, settings, seconds] of [['small tank', smallTank, 4], ['default tank', {}, 5]]) {
  test(`the swimmer tracks a food plume on either side and eats with the snout in the ${name}`, () => {
    for (const offset of [-2, 2]) {
      const { lab, x, y, net } = aquarium(settings)
      lab.fluid.edit({ kind: 'source', type: 'food', x: x+4, y: y+offset })
      for (let i=0; i<seconds*60 && lab.fluid.scents.sources.length; i++) lab.advance(5)
      assert.equal(lab.fluid.scents.sources.length, 0)
      assert.equal(lab.fluid.habitat.vitals.hunger, 0)
      assert.ok(spikes(net, offset < 0 ? 'seek_left' : 'seek_right'))
    }
  })
}

test('a rising threat plume on either side triggers an evasive turn before the chase radius', () => {
  for (const offset of [-1, 1]) {
    const { lab, b, x, y, net } = aquarium()
    lab.fluid.edit({ kind: 'source', type: 'threat', x: x+5, y: y+offset })
    lab.advance(1200)
    assert.ok(spikes(net, offset < 0 ? 'flee_right' : 'flee_left'))
    assert.ok((b.mesh[1]-y)*offset < -2)
    assert.equal(lab.fluid.habitat.vitals.health, 100)
    assert.equal(lab.fluid.scents.sources[0].phase, undefined)
  }
})

test('fatigue interrupts tail drive, recovery resumes it and hunger increases search sensitivity', () => {
  const { lab, net } = aquarium({ recoveryRate: 5 })
  Object.assign(lab.fluid.habitat.vitals, { fatigue: 55, hunger: 65 })
  lab.advance(900)
  assert.equal(spikes(net,'rest'), 1)
  assert.equal(beats(net), 0)
  assert.ok(lab.fluid.habitat.vitals.fatigue < 41)
  lab.advance(900)
  assert.ok(beats(net) > 4)
  assert.ok(net.exc[net.index.get('seek_left')] > 1)
  assert.ok(net.inh[net.index.get('seek_right')] > 1)
  lab.reset()
  assert.equal(lab.state().inputs.hunger, 0)
  assert.equal(lab.state().inputs.fatigue, 0)
})

test('head-on contact triggers the nose, lateral contact triggers only the facing skin and the network turns away', () => {
  const { lab, b, x } = aquarium()
  lab.fluid.edit({kind:'move', dx: lab.fluid.width - x, dy:0})
  assert.equal(lab.state().inputs.skin_nose, 1)
  lab.advance(900)
  assert.ok(spikes(lab.controller.net, 'skin_nose'))
  assert.ok(Math.abs(b.angle-Math.PI) > 1)
  assert.ok(b.mesh[0] < lab.fluid.width - .4)
  for (const side of ['left','right']) {
    const { lab } = aquarium()
    lab.fluid.edit({kind:'move', dx:0, dy:side === 'left' ? -lab.fluid.height : lab.fluid.height})
    const skin = Object.entries(lab.state().inputs).filter(([id,v])=>id.startsWith('skin') && v === 1)
    assert.ok(skin.length && skin.every(([id]) => id.endsWith(side)))
  }
})

test('short finger taps survive a paused frame, turn the swimmer away, never move it directly or change health', () => {
  for (const sign of [-1,1]) {
    const { lab, b, net, x, y } = aquarium()
    lab.handle('pause', {paused:true})
    const p = skinPoint(b.mesh, .18, sign)
    lab.frame({edits:[{kind:'finger', ...p}, {kind:'fingerUp'}]})
    lab.sync(10)
    const id = sign===1 ? 'skin2_left':'skin2_right'
    assert.equal(lab.state().inputs[id],1)
    assert.equal(b.mesh[0],x)
    assert.equal(b.mesh[1],y)
    lab.handle('step')
    assert.equal(lab.state().inputs[id],0)
    assert.equal(spikes(net,id),1)
    lab.advance(450)
    assert.equal(spikes(net, 'escape'), 0)
    assert.ok((b.angle-Math.PI)*sign > .65)
    assert.equal(lab.fluid.habitat.vitals.health,100)
    assert.equal(lab.fluid.scents.sources.length,0)
  }
})

test('a held finger remains active until release, timeout or reset', () => {
  const { lab, x, y } = aquarium()
  const touch = () => lab.frame({edits:[{kind:'finger', x, y}]})
  lab.sync(0)
  touch()
  lab.advance(6)
  assert.equal(lab.state().inputs.skin_nose, 1)
  lab.frame({edits:[{kind:'fingerUp'}]})
  assert.equal(lab.state().inputs.skin_nose, 0)
  touch()
  lab.sync(900)
  assert.equal(lab.fluid.finger, null)
  // The head is moving now, so the water can still cause subthreshold input.
  assert.ok(lab.state().inputs.skin_nose < .95)
  assert.throws(()=>lab.frame({edits:[{kind:'finger',x:NaN,y}]}))
  touch()
  lab.reset()
  assert.equal(lab.state().inputs.skin_nose, 0)
})

test('hover activates only receptors within the cursor and leaves no stale contact on pause', () => {
  const { lab, x, y } = aquarium()
  lab.handle('pause', { paused: true })
  const after = lab.frame({}).meta.stamp
  const hover = radius => lab.frame({ after, edits: [{ kind:'finger', x:x+.2, y, radius, hover:true }] })
  assert.equal(hover(.21).field, undefined)
  assert.equal(lab.state().inputs.skin_nose, 1)
  assert.equal(lab.state().inputs.skin0_left, 0)
  hover(.19)
  assert.equal(lab.state().inputs.skin_nose, 0)
  hover(.21)
  lab.frame({ edits: [{kind:'fingerUp'}] })
  assert.equal(lab.state().inputs.skin_nose, 0)
  assert.throws(() => hover(-1))
  assert.throws(() => hover(Infinity))
})
