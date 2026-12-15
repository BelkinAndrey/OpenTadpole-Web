import test from 'node:test'
import assert from 'node:assert/strict'
import { anchors, createTopology, fixed, profile, profileLength, noseY } from '../src/neural/anatomy.js'
import { createForager } from '../src/neural/example.js'
import { Lab } from '../src/neural/lab.js'
import { skinPoint } from '../src/sim/tadpole.js'
import { examples } from '../src/genetics/examples.js'
import {
  cross, duplicate, gradients, mutate, newAxon, newGene, newGenome, position, synthesize, tip, vector,
} from '../src/genetics/genome.js'

const near = (a,b) => assert.ok(Math.abs(a-b)<1e-6, a+' vs '+b)
const plan = (...genes) => ({...newGenome(), genes})
const at = (along,across=50) => newGene('neuron',{along,across})

test('gradients span the actual head and tail sections, including both skin edges', () => {
  for (const along of [.1, 3.7, 16, 29, 55, 96, 99.9]) for (const across of [0, 20, 50, 95, 100]) {
    const p = position({along,across})
    near(p.y,noseY+along*profileLength/100)
    near(p.x,skinPoint(profile,along/100,1-across*.02).x)
    near(gradients(p).across,across)
    near(gradients(p).along,along)
  }
  for(const n of anchors) {
    const p=position(gradients(n))
    near(p.x,n.x)
    near(p.y,n.y)
  }
  assert.ok(Math.abs(position({along:90,across:0}).x)<Math.abs(position({along:15,across:0}).x))
})

test('bearings point clockwise from the nose and survive a vector round trip', () => {
  const origin=position(at(25))
  for (const angle of [0,30,90,153.4,180,270,359]) {
    const target=tip(origin,{angle,distance:11})
    const reverse=vector(origin,target)
    near(reverse.distance,11)
    near(reverse.angle,angle)
  }
})

test('second pass resolves nearest matching targets regardless of record order and reports misses', () => {
  const source=at(10), close=at(20), b=at(21), c=at(22), far=at(25)
  close.neuron.polarity='inh'
  for (const n of [b,c,far]) n.neuron.polarity='exc'
  source.neuron.polarity='inh'
  source.axons.push({...newAxon(),target:'exc',count:2}, {...newAxon(),target:'inh',kind:'mod_exc',delay:9},
    {...newAxon(),target:'motor',tolerance:.1})
  const g=plan(source,close,c,far,b)
  for(const genes of [g.genes,[...g.genes].reverse()]) {
    const {net,missed,owners}=synthesize(plan(...genes))
    assert.deepEqual(net.synapses.map(s=>owners.get(s.target)),[b.id,c.id,close.id])
    assert.deepEqual(net.synapses.map(s=>s.weight),[-1,-1,1])
    assert.equal(net.synapses[2].kind,'mod_exc')
    assert.equal(net.synapses[2].delay,9)
    assert.equal(missed.length,1)
    assert.equal(missed[0].index,2)
  }
  b.along=50
  assert.deepEqual(synthesize(g).projections[0].contacts.map(n=>n.id),['gene_'+c.id])
})

test('a base neuron record changes settings and sends to a port without moving or duplicating the anchor', () => {
  const nose = newGene('neuron',null,'skin_nose')
  const group = newGene('ganglion',{along:10,across:50})
  nose.neuron.threshold=.88
  nose.axons.push({...newAxon(),target:'port'})
  const motor=fixed.get('motor0_left')
  group.axons.push({...newAxon(),target:'motor',...vector(position(group),motor)})
  const g=plan(nose,group)
  const {net}=synthesize(g)
  assert.deepEqual(net.neurons.find(n=>n.id===nose.anchor),{...fixed.get(nose.anchor),threshold:.88})
  assert.equal(net.neurons.length,anchors.length+group.group.count)
  assert.equal(net.ganglia.length,1)
  assert.ok(net.synapses.some(s=>s.source===nose.anchor && s.target===net.ganglia[0].id))
  assert.ok(net.synapses.some(s=>s.source===net.ganglia[0].id && s.target===motor.id))
  assert.deepEqual(net,synthesize(JSON.parse(JSON.stringify(g))).net)
  group.group.seed++
  assert.notDeepEqual(net.neurons,synthesize(g).net.neurons)
  const copy=duplicate(nose)
  assert.equal(copy.anchor,undefined)
  assert.equal(synthesize(plan(nose,copy)).net.neurons.length,50)
})

test('both original swimming circuits grow the same synapses and run in the lab', () => {
  const [reflex,wave,search]=examples()
  const keys=(net,owners)=>net.synapses.map(s=>[
    owners?.get(s.source)??s.source,owners?.get(s.target)??s.target,s.delay,s.weight,s.kind
  ].join('/')).sort()
  for (const [g,original] of [[wave,createTopology()],[search,createForager()]]) {
    const {net,owners,missed}=synthesize(g)
    assert.deepEqual(missed,[])
    assert.deepEqual(keys(net,owners),keys(original))
    const settings={maxFood:0,threatCount:0}
    const a=new Lab(settings,original), b=new Lab(settings,net)
    a.advance(600)
    b.advance(600)
    near(a.fluid.swimmer.x,b.fluid.swimmer.x)
    near(a.fluid.swimmer.y,b.fluid.swimmer.y)
    assert.ok(b.fluid.swimmer.x>b.settings.width*.37)
  }
  assert.equal(synthesize(reflex).net.ganglia.length,2)
  assert.deepEqual(synthesize(newGenome()).net,createTopology(false))
})

test('mutation, duplication and gradient crossover preserve source records and unique IDs', () => {
  const [a,b]=examples()
  const snapshot=structuredClone([a,b])
  const m=mutate(a.genes[0],10,77)
  assert.deepEqual(m,mutate(a.genes[0],10,77))
  assert.notDeepEqual(m,a.genes[0])
  const copy=duplicate(m)
  assert.notEqual(copy.id,m.id)
  copy.axons[0].delay=50
  assert.notEqual(m.axons[0].delay,50)
  const child=cross(a,b,21)
  assert.ok(child.genes.some(g=>g.type==='ganglion'))
  assert.ok(child.genes.some(g=>g.along>21))
  child.genes[0].neuron.bias=18
  assert.deepEqual([a,b],snapshot)
  synthesize(child)
  const moved=structuredClone(a)
  moved.genes[0].along=74
  const hybrid=cross(a,moved,21)
  assert.equal(hybrid.genes.filter(g=>g.id===a.genes[0].id).length,1)
  for (const g of examples()) synthesize(plan(...g.genes.map((n,i)=>mutate(n,30,i))))
})

test('invalid input is rejected before use in the editor', () => {
  const a=at(20)
  assert.throws(()=>synthesize(plan(a,a)))
  assert.throws(()=>synthesize(plan({...a,across:101})))
  assert.throws(()=>synthesize(plan({...a,anchor:'skin_nose'})))
  const nose = newGene('neuron',null,'skin_nose')
  assert.throws(()=>synthesize(plan({...nose,along:20})), /закреплены/)
  for(const patch of [{count:1.5},{delay:0},{target:'invalid'},{target:['any']},{distance:NaN}])
    assert.throws(()=>synthesize(plan({...a,axons:[{...newAxon(),...patch}]})))
})
