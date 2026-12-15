import test from 'node:test'
import assert from 'node:assert/strict'
import { Worker } from 'node:worker_threads'
import { once } from 'node:events'
import { examples } from '../src/genetics/examples.js'
import { newGenome, synthesize } from '../src/genetics/genome.js'
import { randomStream } from '../src/neural/network.js'
import { Lab } from '../src/neural/lab.js'
import { skinPoint } from '../src/sim/tadpole.js'
import { Trial } from '../src/population/trial.js'
import { addMembers, conditions, crossoverSites, defaults, emptyPool, nextCycle, signature, specimenGenome } from '../src/population/breeding.js'

const [genome,wave] = examples()
const config = { ...conditions({...defaults,seconds:2},{}),speed:0,genome }
const founders = n => addMembers(emptyPool(),genome,n,0,[],21,randomStream(7))

test('a specimen carries its colours and markings through synthesis, saved circuits, paused frames and reset',()=>{
  const [a,b]=founders(2).members
  const saved=JSON.parse(JSON.stringify(specimenGenome(a)))
  assert.deepEqual(saved.look,a.look)
  assert.equal(genome.look,undefined)
  const net=synthesize(saved).net
  assert.deepEqual(net.look,a.look)
  const lab=new Lab({},JSON.parse(JSON.stringify(net)))
  lab.handle('pause',{paused:true})
  const {stamp:after,look}=lab.frame({}).meta
  assert.deepEqual(look,a.look)
  const brain=lab.controller
  lab.handle('topology',{topology:synthesize(specimenGenome(b)).net,revision:1})
  const cached=lab.frame({after})
  assert.equal(cached.field,undefined)
  assert.deepEqual(cached.meta.look,b.look)
  assert.notDeepEqual(cached.meta.look,look)
  assert.equal(lab.controller,brain)
  lab.reset()
  assert.deepEqual(lab.frame({}).meta.look,b.look)
  lab.setTopology(synthesize(genome).net,2)
  assert.equal(lab.frame({}).meta.look,undefined)
  assert.throws(()=>synthesize({...saved,look:{...a.look,pattern:-1}}),/окрас/)
})

test('exact clones inherit markings, mutated copies are independent, hybrids inherit both parent colours',()=>{
  const pool=founders(2)
  const [a,b]=pool.members
  const snapshot=structuredClone(pool)
  const clone=addMembers(pool,null,1,0,[a]).members.at(-1)
  assert.deepEqual(clone.look,a.look)
  assert.deepEqual(clone.genome,a.genome)
  assert.notEqual(clone.genome.genes,a.genome.genes)
  assert.equal(clone.generation,1)
  const mutant=addMembers(pool,null,1,8,[b],21,randomStream(85)).members.at(-1)
  assert.notDeepEqual(mutant.genome,b.genome)
  const site=crossoverSites(a,mutant)[0]
  const child=addMembers(pool,null,1,0,[a,mutant],site).members.at(-1)
  assert.equal(child.look.hue,a.look.hue)
  assert.equal(child.look.accent,mutant.look.hue)
  assert.equal(child.parents.length,2)
  assert.equal(child.generation,2)
  assert.ok(child.genome.genes.some(g=>g.along<site))
  assert.ok(child.genome.genes.some(g=>g.along>=site))
  assert.throws(()=>addMembers(pool,null,1,0,[a,b],0))
  assert.throws(()=>addMembers(pool,null,1,0,[a,a],21))
  assert.deepEqual(snapshot,pool)
})

test('cohorts preserve the best measured survivors and produce exactly the requested number each cycle',()=>{
  let pool=founders(9)
  pool.options={...pool.options,births:2,lifespan:3}
  for (const p of pool.members) p.result={key:'session',fitness:p.number}
  assert.throws(()=>nextCycle(pool,'other'))
  const stream=randomStream(31)
  pool=nextCycle(pool,'session',stream)
  assert.deepEqual(pool.members.map(m=>m.number),[6,7,8,9,10,11])
  assert.equal(pool.members[0].age,1)
  assert.ok(pool.members.at(-1).parents.every(p=>p.number>=5))
  assert.throws(()=>nextCycle(pool,'session'))
  for(let i=0;i<5;i++){
    for (const p of pool.members) p.result={key:'session',fitness:p.number}
    pool=nextCycle(pool,'session',stream)
    assert.equal(pool.members.length,6)
    assert.equal(pool.members.filter(p=>p.result===undefined).length,2)
    assert.ok(pool.members.every(p=>synthesize(p.genome)))
  }
  assert.equal(pool.cycle,6)
  assert.equal(new Set(pool.members.map(p=>p.number)).size,6)
})

test('single founder and a genome with no crossover sites can reproduce autonomously',()=>{
  const pool=addMembers(emptyPool(),newGenome(),1,0)
  pool.members[0].result={key:'k',fitness:0}
  const next=nextCycle(pool,'k',randomStream(1))
  assert.equal(next.members.length,3)
  assert.deepEqual(crossoverSites(next.members[1],next.members[2]),[])
  assert.equal(next.members[1].parents.length,1)
  assert.throws(()=>addMembers(pool,wave,120,0))
})

test('fitness comparability tracks environment and objective but ignores rendering and speed',()=>{
  const key=(options,settings)=>signature(conditions({...defaults,...options},settings))
  assert.equal(key({},{}),key({speed:1},{manual:true,tempo:5,display:'ink',panelHidden:true}))
  for (const patch of [{metric:'food'},{seconds:10},{seed:2}]) assert.notEqual(key({},{}),key(patch,{}))
  for (const scene of [{maxFood:2},{width:18},{viscosity:.5},{fatigueRate:1},{receptorContrast:2}])
    assert.notEqual(key({},{}),key({},scene))
})

test('accelerated trial and ordinary Lab produce identical spikes, motion and scent events in independent tanks',()=>{
  const scene={...config.settings,maxFood:14,threatCount:6,width:33,height:19,manual:true}
  const trial=new Trial({...config,settings:scene})
  const normal=new Lab({...scene,manual:false},synthesize(genome).net,randomStream(config.seed))
  const untouched=new Trial({...config,settings:scene,speed:1})
  const initial=structuredClone(normal.fluid.habitat.sources)
  assert.deepEqual(trial.lab.fluid.habitat.sources,initial)
  assert.equal(trial.lab.settings.manual,false)
  assert.equal(trial.advance(30).elapsed,.5)
  assert.equal(trial.advance(300).elapsed,2)
  normal.advance(600)
  assert.deepEqual(trial.lab.controller.net.counts,normal.controller.net.counts)
  assert.deepEqual(trial.lab.fluid.swimmer.mesh,normal.fluid.swimmer.mesh)
  assert.deepEqual(trial.lab.fluid.habitat.sources,normal.fluid.habitat.sources)
  assert.deepEqual(untouched.lab.fluid.habitat.sources,initial)
  assert.equal(untouched.lab.time,0)
})

test('food fitness counts actual snout contacts, not spawns, respawns or hunger resets',()=>{
  const trial=new Trial({...config,metric:'food',settings:{maxFood:0,threatCount:0}})
  const f=trial.lab.fluid
  const feed = ()=>f.habitat.sources.push({type:'food',...skinPoint(f.swimmer.mesh,0)})
  feed()
  assert.equal(trial.advance(1).fitness,1)
  feed()
  f.habitat.sources.push({type:'food',x:3,y:7})
  const result=trial.advance(1000)
  assert.equal(result.fitness,2)
  assert.equal(result.meals,2)
  assert.equal(result.elapsed,2)
  assert.equal(result.done,true)
  feed()
  assert.equal(trial.advance(10).fitness,2)
})

test('death ends both fitness modes on the exact physics frame',()=>{
  for (const metric of ['life','food']) {
    const trial=new Trial({...config,metric,settings:{maxFood:0,threatCount:0}})
    const f=trial.lab.fluid
    assert.equal(trial.advance(60).done,false)
    f.habitat.vitals.health=5
    f.habitat.sources.push({type:'threat',...skinPoint(f.swimmer.mesh,0)})
    const final=trial.advance(300)
    assert.equal(final.health,0)
    assert.equal(final.done,true)
    assert.equal(final.elapsed,61/60)
    assert.equal(final.fitness,metric==='life'?61/60:0)
  }
  assert.throws(()=>new Trial({...config,seconds:0}))
})

test('Node worker streams progress and the starter swimmer actually eats on the demonstration seed', async ()=>{
  const worker=new Worker(new URL('../src/population/trial.node.js',import.meta.url),{workerData:{...config,metric:'food',seconds:10}})
  const samples=[]
  worker.on('message',m=>samples.push(m))
  const [code]=await once(worker,'exit')
  assert.equal(code,0)
  assert.equal(samples[0].elapsed,0)
  assert.equal(samples.at(-1).elapsed,10)
  assert.ok(samples.at(-1).fitness>=1)
  assert.equal(samples.at(-1).done,true)
})

test('survival is limited to five minutes and an unfed resting swimmer cannot outlast it',()=>{
  const {settings,metric,seconds}=conditions(defaults,{})
  assert.equal(metric,'life')
  assert.equal(seconds,300)
  const lab=new Lab({...settings,maxFood:0,threatCount:0})
  const habitat=lab.fluid.habitat
  for(let second=0;second<seconds;second++) habitat.step(1,{effort:0})
  assert.equal(habitat.vitals.health,0)
})
