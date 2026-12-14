import test from 'node:test'
import assert from 'node:assert/strict'
import { createTopology, anchors, neuronDefaults, profile, profileLength, noseY, headCenter, stations } from '../src/neural/anatomy.js'
import { Network } from '../src/neural/network.js'
import { addGanglion, connectGanglia, validateTopology, upgradeTopology, arrange } from '../src/neural/topology.js'
import { Lab } from '../src/neural/lab.js'
import { sense } from '../src/neural/controller.js'
import { skinPoint } from '../src/sim/tadpole.js'

const node = (id, opts = {}) => ({ ...neuronDefaults, id, label: id, x: 0, y: 0, ...opts })
const edge = (source, target, weight, delay = 1, kind = 'direct') => ({ id: source+'-'+target+'-'+kind, source, target, weight, delay, kind })
const lab = starter => new Lab({ maxFood: 0, threatCount: 0 }, createTopology(starter))
const near = (a,b) => assert.ok(Math.abs(a-b) < 1e-5, a+' vs '+b)

test('LIF accepts current and leaks while refractory, retain fires again, reset clears potential', () => {
  const net = new Network({ neurons: [node('a'),node('b',{reset_mode:'reset'})], synapses: [], ganglia: [] })
  net.inject('a',2)
  net.inject('b',2)
  assert.deepEqual([...net.step()],[1,1])
  assert.deepEqual([...net.v],[2,0])
  net.inject('b',.5)
  assert.deepEqual([...net.step()],[0,0])
  near(net.v[0],1.84)
  near(net.v[1],.5)
  assert.deepEqual([...net.step()],[0,0])
  assert.deepEqual([...net.step()],[1,0])
})

test('E and I modulate same-tick delayed inputs independently, decay and clip without direct drive', () => {
  const net = new Network({ neurons: [node('s'),node('t',{threshold:100})], ganglia: [], synapses: [
    edge('s','t',2,2), edge('s','t',-1,2), edge('s','t',.5,2,'mod_exc'),
    edge('s','t',-.75,2,'mod_inh'), edge('s','t',100,3,'mod_exc'), edge('s','t',-100,3,'mod_inh')] })
  net.inject('s',1)
  net.step()
  net.step()
  assert.equal(net.v[1],0)
  net.step()
  near(net.v[1],2*1.5-.25)
  net.step()
  assert.equal(net.exc[1],10)
  assert.equal(net.inh[1],0)
  near(net.v[1],2.75*.92)
  net.step()
  near(net.exc[1],1+9*Math.exp(-.01/2))
  near(net.inh[1],1-Math.exp(-.01/2))
})

test('one ganglion port receives from a neuron and forwards each member spike without an extra tick', () => {
  const graph = createTopology(false)
  graph.neurons.push(node('a'), node('b'))
  graph.ganglia.push({id:'g', label:'Группа', x:0, y:0, radius:100, members:['a','b']})
  graph.synapses.push(edge('skin_nose','g',1), edge('g','motor0_left',.6))
  const net = new Network(validateTopology(JSON.parse(JSON.stringify(graph))))
  const fired = id => net.spikes[net.index.get(id)]
  net.inject('skin_nose', 2)
  net.step()
  assert.deepEqual(['skin_nose','a','b','motor0_left'].map(fired), [1,0,0,0])
  net.step()
  assert.deepEqual(['a','b','motor0_left'].map(fired), [1,1,0])
  net.step()
  assert.equal(fired('motor0_left'), 1)
})

test('connector broadcasts all spikes with source polarity through the 256-tick delay ring', () => {
  const neurons = [node('a',{polarity:'exc'}),node('b',{polarity:'inh'}),node('c'),node('d')]
  const net = new Network({ neurons, ganglia: [{id:'g1',members:['a','b']},{id:'g2',members:['c','d']}],
    synapses:[edge('g1','g2',2,256),edge('g1','g2',.5,256,'mod_exc')] })
  net.inject('a',1)
  net.inject('b',1)
  for(let i=0;i<256;i++) net.step()
  assert.equal(net.counts[2],0)
  net.step()
  assert.deepEqual([...net.spikes],[0,0,1,1])
  near(net.v[2],2)
  near(net.v[3],2)
  assert.equal(net.history[0].rates.g1,10)
  assert.equal(net.history[0].rates.g2,0)
  for(let i=0;i<3000;i++) net.step()
  assert.equal(net.history.length,300)
})

test('49 anatomical anchors remain fixed on the enlarged profile through editing and layout', () => {
  const graph = createTopology()
  assert.equal(profileLength,15600*5)
  assert.equal(anchors.length,49)
  assert.equal(anchors.filter(n=>n.kind==='sensor').length,33)
  const nose = anchors.find(n=>n.id==='skin_nose')
  near(nose.x,0)
  near(nose.y,noseY)
  for (const side of ['left','right']) {
    const sign = side==='left' ? 1 : -1
    const cells = anchors.filter(n=>n.id.endsWith('_'+side))
    assert.equal(cells.filter(n=>n.id.startsWith('skin')).length,5)
    const motors = cells.filter(n=>n.kind==='motor')
    const bends = cells.filter(n=>n.id.startsWith('bend'))
    assert.equal(motors.length,8)
    assert.equal(bends.length,8)
    let last = .30
    for (const n of motors.flatMap((m,i)=>[bends[i],m])) {
      const s = (n.y-noseY)/profileLength
      assert.ok(s>last && s<1)
      assert.ok(sign*n.x<0 && Math.abs(n.x)<Math.abs(skinPoint(profile,s,sign).x))
      last = s
    }
  }
  arrange(graph)
  validateTopology(graph)
  assert.deepEqual(graph.neurons.slice(0,49), anchors)
  graph.neurons[0].x++
  assert.throws(()=>validateTopology(graph))
  graph.neurons.shift()
  assert.throws(()=>validateTopology(graph))
})

test('v1 graphs keep custom connections, thresholds and relative ganglion layout, without wiring new motors', () => {
  const old = createTopology(false)
  old.format_version = 1
  old.neurons = old.neurons.filter(n=>!/^skin_nose$|^(motor|skin|bend)[3-7]_/.test(n.id))
  const cheek = old.neurons.find(n=>n.id==='skin1_left')
  Object.assign(cheek,{label:'Контакт',threshold:2.5})
  old.neurons.push(node('custom',{x:20,y:10}))
  old.ganglia.push({id:'g',label:'Группа',x:10,y:15,radius:50,members:['custom']})
  old.groups.push({id:'frame',label:'Рамка',x:-100,y:-100,w:200,h:200,color:'#012345',comment:''})
  old.synapses.push(edge('skin1_left','custom',.4),edge('g','motor2_right',2,5,'mod_inh'))
  const graph = validateTopology(upgradeTopology(old))
  assert.equal(graph.format_version,4)
  assert.equal(graph.neurons.length,50)
  assert.equal(graph.neurons.find(n=>n.id==='skin2_left').threshold,2.5)
  assert.equal(graph.neurons.find(n=>n.id==='skin2_left').label,'Контакт')
  assert.equal(graph.neurons.find(n=>n.id==='custom').y,headCenter+10)
  assert.equal(graph.ganglia[0].y,headCenter+15)
  assert.equal(graph.groups[0].y,headCenter-100)
  assert.deepEqual(graph.synapses,[{...old.synapses[0],source:'skin2_left'},{...old.synapses[1],target:'motor7_right'}])
  assert.equal(upgradeTopology(graph),graph)
  assert.equal(old.format_version,1)
})

test('v2 graphs retain their wiring and scale neurons, ganglia and frames with the profile once', () => {
  const old = createTopology()
  old.format_version = 2
  old.neurons = old.neurons.filter(n=>!/^bend[3-7]_/.test(n.id))
  for (const n of old.neurons) { n.x /= 5; n.y /= 5 }
  Object.assign(old.neurons.find(n=>n.id==='bend2_left'),{label:'Кончик хвоста',threshold:1.75})
  old.neurons.push(node('custom',{x:220,y:5700}))
  old.ganglia.push({id:'g',label:'Группа',x:200,y:5700,radius:50,members:['custom']})
  old.groups.push({id:'f',label:'Рамка',x:120,y:5600,w:160,h:220,color:'#012345',comment:''})
  old.synapses.push(edge('bend2_left','custom',.4),edge('g','bend1_right',2,5,'mod_inh'))
  const a = new Lab({},old)
  const graph = a.project.topology
  assert.equal(graph.neurons.length,53)
  assert.equal(graph.synapses.length,20)
  assert.equal(graph.neurons.find(n=>n.id==='bend7_left').threshold,1.75)
  assert.equal(graph.neurons.find(n=>n.id==='bend7_left').label,'Кончик хвоста')
  assert.equal(graph.neurons.find(n=>n.id==='bend3_right').label,'Изгиб 4 П')
  assert.deepEqual(graph.synapses.slice(-2),[{...old.synapses.at(-2),source:'bend7_left'},{...old.synapses.at(-1),target:'bend3_right'}])
  assert.deepEqual(graph.neurons.at(-1),node('custom',{x:1100,y:28500}))
  assert.deepEqual(graph.ganglia[0],{...old.ganglia[0],x:1000,y:28500,radius:250})
  assert.deepEqual(graph.groups[0],{...old.groups[0],x:600,y:28000,w:800,h:1100})
  assert.equal(upgradeTopology(graph),graph)
  assert.equal(old.format_version,2)
})

test('seeded ganglia, sign filters, maximum distance, direction and duplicate suppression', () => {
  const params = { id:'g', label:'Тест', x:0, y:0, count:5, radius:50, density:1, excitatory:1, mode:'neurons',
    weight:.5, delay:2, seed:42 }
  const graph = createTopology(false)
  addGanglion(graph,params)
  assert.equal(graph.synapses.length,20)
  assert.ok(graph.synapses.every(s=>s.source!==s.target && s.weight===.5))
  addGanglion(graph,{...params,id:'h', x:500,excitatory:0,density:0})
  const projection = { ...params, id:'p', source:'g', target:'h', source_polarity:'exc',target_polarity:'inh',kind:'mod_inh' }
  connectGanglia(graph,{...projection,max_distance:50})
  connectGanglia(graph,{...projection,source_polarity:'inh'})
  assert.equal(graph.synapses.length,20)
  connectGanglia(graph,projection)
  connectGanglia(graph,projection)
  assert.equal(graph.synapses.length,45)
  assert.ok(graph.synapses.slice(20).every(s=>s.source.startsWith('g.') && s.target.startsWith('h.')))
  validateTopology(graph)
})

test('two observers share a 100 Hz neural and 60 Hz fluid clock, with pause, step, tempo and reset', () => {
  const a = lab(true)
  assert.equal(a.settings.tempo, 1)
  a.sync(0)
  a.sync(100)
  a.sync(100)
  assert.equal(a.controller.net.tick,10)
  near(a.fluid.elapsed,.1)
  a.handle('pause',{paused:true})
  a.sync(200)
  a.sync(220)
  assert.equal(a.controller.net.tick,10)
  a.handle('step')
  assert.equal(a.controller.net.tick,11)
  a.handle('settings',{tempo:10})
  a.handle('pause',{paused:false})
  a.sync(320)
  assert.equal(a.controller.net.tick,111)
  near(a.fluid.elapsed,1.1)
  a.handle('reset')
  assert.equal(a.state().tick,0)
  assert.equal(a.fluid.elapsed,0)
  assert.equal(a.state().history.length,0)
  assert.ok(a.state().activity.counts.every(n=>n===0))
  assert.equal(a.settings.tempo,10)
})

test('a disconnected network cannot swim, motor spikes bend the tail and manual overrides only the drive', () => {
  const a = lab(false), b = a.fluid.swimmer, start = b.x
  a.advance(120)
  assert.equal(b.x,start)
  assert.equal(a.fluid.habitat.vitals.fatigue,0)
  a.handle('inject',{id:'motor0_left'})
  a.advance(30)
  assert.ok(b.q[0] > 0)
  assert.ok(a.fluid.habitat.vitals.fatigue > 0)
  a.handle('reset')
  a.configure({manual:true})
  a.advance(300)
  assert.ok(a.fluid.swimmer.x > start+.3)
  assert.equal(a.controller.net.tick,100)
  assert.equal(a.controller.net.counts[a.controller.net.index.get('motor0_left')],0)
})

test('starter circuit drives the swimmer even with manual amplitude and frequency at zero', () => {
  const a = lab(true)
  a.configure({frequency:0,amplitude:0})
  const x = a.fluid.swimmer.x
  a.advance(600)
  assert.ok(a.fluid.swimmer.x > x+1)
  assert.ok(anchors.filter(n=>n.kind==='motor').every(n=>a.controller.net.counts[a.controller.net.index.get(n.id)]>0))
  assert.ok(anchors.filter(n=>n.id.startsWith('bend')).every(n=>a.controller.net.counts[a.controller.net.index.get(n.id)]>0))
  const net = a.controller.net
  const graph = structuredClone(a.project.topology)
  graph.neurons.at(-1).x++
  a.setTopology(graph,1)
  assert.equal(a.controller.net,net)
  assert.throws(()=>a.setTopology(graph,1))
  a.setTopology(createTopology(false),2)
  assert.equal(a.controller.net.tick,200)
  assert.ok(a.controller.net.queue.every(slot=>slot.every(x=>x===0)))
})

test('each of the eight motor pairs produces a distinct, opposing tail command', () => {
  const targets = new Set()
  for (let i=0;i<8;i++) {
    const [left,right] = ['left','right'].map(side=>{
      const a = lab(false)
      a.handle('inject',{id:'motor'+i+'_'+side})
      a.advance(6)
      const drive = a.controller.drive()
      assert.ok(drive.levels[side]>0)
      assert.ok(Math.hypot(...a.fluid.swimmer.q)>0)
      return drive.target
    })
    left.forEach((value,k)=>near(value,-right[k]))
    targets.add(left.map(v=>v.toFixed(5)).join(','))
  }
  assert.equal(targets.size,8)
  const c = lab(false).controller
  for (const id in c.tension) c.tension[id]=1
  assert.deepEqual(c.drive().levels,{left:1,right:1})
  near(Math.hypot(...c.drive().target),0)
})

test('touch receptors distinguish both sides and transmit an instant feeding contact for one tick', () => {
  const a = lab(false), f = a.fluid
  for (const side of ['left','right']) for (const [i,s] of stations.entries()) {
    f.edit({kind:'clearSources'})
    f.edit({kind:'source',type:'threat',...skinPoint(f.swimmer.mesh,s,side==='left'?1:-1)})
    const contacts = Object.entries(sense(f,4)).filter(([k,v])=>k.startsWith('skin') && v===1)
    assert.deepEqual(contacts,[['skin'+i+'_'+side,1]])
  }
  f.edit({kind:'clearSources'})
  f.edit({kind:'source',type:'food',...skinPoint(f.swimmer.mesh,0)})
  assert.equal(f.scents.sources.length,0)
  assert.equal(a.state().inputs.skin_nose,1)
  a.advance(3)
  const net = a.controller.net
  assert.equal(net.spikes[net.index.get('skin_nose')],1)
  assert.equal(sense(f,4).skin_nose,0)
})

test('scent, skin and proprioceptive signals reflect the live deformed body, including a manual bend', () => {
  const a=lab(false), f=a.fluid, b=f.swimmer
  const p=skinPoint(b.mesh,.18,1)
  f.edit({kind:'source',type:'threat',...p})
  const left=b.readReceptors(f).left
  f.edit({kind:'source',type:'food',x:left.x,y:left.y-.65})
  for (let i=0;i<12;i++) f.scents.step(f,1/60)
  const input = sense(f,4)
  assert.equal(input.skin2_left,1)
  assert.equal(input.skin2_right,0)
  assert.ok(input.food_left>input.food_right)
  assert.ok(input.threat_left>input.threat_right)
  const tail=skinPoint(b.mesh,.9)
  f.edit({kind:'hold'})
  f.edit({kind:'bend',s:.9,x:tail.x,y:tail.y+2})
  assert.ok(Object.entries(sense(f,4)).some(([id,v])=>id.startsWith('bend')&&v>.03))
})
