import test from 'node:test'
import assert from 'node:assert/strict'
import { Fluid } from '../src/sim/fluid.js'
import { Tadpole, swimDefaults, triangles, skinPoint, bodyLength } from '../src/sim/tadpole.js'
import { fixedStep } from '../src/sim/fields.js'

function stillTank() {
  const f = new Fluid(160, 90)
  f.u.fill(0); f.v.fill(0)
  return f
}

function rmsDivergence(f) {
  let total = 0, count = 0
  for (let j = 0; j < f.ny; j++) for (let i = 0; i < f.nx; i++) {
    const k = i + j * f.stride
    const div = (f.u[k+1] - f.u[k]) / f.dx + (f.v[k+f.stride] - f.v[k]) / f.dy
    total += div * div
    count++
  }
  return Math.sqrt(total / count)
}

test('pressure projection reduces divergence and preserves the closed tank walls', () => {
  const f = stillTank()
  f.push(65, 50, 60, -8, 12, 1)
  const before = rmsDivergence(f)
  assert.ok(before > 0)
  f.project(18)
  assert.ok(rmsDivergence(f) < before * .2)
  for (let j = 0; j < f.ny; j++) {
    assert.equal(f.u[j*f.stride], 0); assert.equal(f.u[j*f.stride+f.nx], 0)
  }
  for (let i = 0; i < f.nx; i++) {
    assert.equal(f.v[i], 0); assert.equal(f.v[f.ny*f.stride+i], 0)
  }
})

test('projection and diffusion agree when the tank and flow axes are transposed', () => {
  const a = new Fluid(32, 18), b = new Fluid(18, 32)
  a.push(2, 7, 9, -3, 3, 1)
  b.push(7, 2, -3, 9, 3, 1)
  for (const f of [a, b]) {
    f.project(18)
    f.diffuse(f.u, f.u0, f.openU, .2, .2)
    f.diffuse(f.v, f.v0, f.openV, .2, .2)
  }
  for (let j = 0; j <= a.ny; j++) for (let i = 0; i <= a.nx; i++) {
    const k = j * a.stride + i, l = i * b.stride + j
    assert.ok(Math.abs(a.u[k] - b.v[l]) < 1e-5)
    assert.ok(Math.abs(a.v[k] - b.u[l]) < 1e-5)
  }
})

function run(f, count, controls = swimDefaults, viscosity = .01) {
  for(let n=0;n<count;n++) f.step(fixedStep,viscosity,controls)
}

test('water and swimmer remain exactly still at zero amplitude or frequency', () => {
  for(const settings of [{amplitude:0,frequency:2,balance:100},{amplitude:52,frequency:0,balance:-100}]){
    const f=new Fluid(32,18), before=f.swimmer.mesh.slice()
    run(f,60,settings)
    assert.deepEqual(f.swimmer.mesh,before)
    assert.ok(f.u.every(v=>v===0) && f.v.every(v=>v===0))
  }
})

test('opposite amplitude balances turn the free swimmer left and right in its own frame', () => {
  for (const balance of [-60, 60]) {
    const f = new Fluid(32,18)
    const b = f.swimmer
    const heading = b.angle - Math.PI
    const startX = b.x, startY = b.y
    run(f, 180, { ...swimDefaults, balance })
    const lateral = (b.y-startY)*Math.cos(heading) - (b.x-startX)*Math.sin(heading)
    assert.ok(Math.sign(balance)*lateral > .5)
    assert.ok(Math.sign(balance)*(b.angle-Math.PI-heading) > .3)
  }
})

test('in quiet water a travelling wave propels the body towards its head and leaves a wake', () => {
  for(const sign of [1,-1]){
    const f=new Fluid(32,18), b=f.swimmer
    b.angle=sign===1?Math.PI:0; b.updateWorld()
    const start=b.x
    run(f,120)
    assert.ok(sign*(b.x-start)>1)
    assert.ok(Math.abs(f.velX(start,b.y))+Math.abs(f.velY(start,b.y))>.05)
  }
})

test('internal actuation alone conserves the position of the centre of mass', () => {
  const b=new Tadpole(32,18), start=[b.x,b.y]
  for(let n=0;n<120;n++){b.actuate(fixedStep,swimDefaults);b.integrate(fixedStep)}
  assert.deepEqual([b.x,b.y],start)
  assert.ok(Math.abs(b.q[0]) + Math.abs(b.q[1]) > .3)
})

test('water alone transports the passive elastic swimmer', () => {
  const f=new Fluid(32,18), b=f.swimmer, start=b.x
  f.push(b.x,b.y,10,0,3,1)
  run(f,60,{amplitude:0,frequency:0})
  assert.ok(b.x>start+.12)
})

test('manual bending preserves the connected mesh and arc length, then relaxes after release', () => {
  const b=new Tadpole(32,18), head=skinPoint(b.mesh,.14),tail=skinPoint(b.mesh,.9)
  b.edit({kind:'hold'});b.edit({kind:'bend',s:.9,x:tail.x,y:tail.y+1.5})
  const held=skinPoint(b.mesh,.14)
  assert.ok(Math.hypot(held.x-head.x,held.y-head.y)<1e-6)
  assert.ok(Math.abs(b.q[2])>.25)
  const vertices=new Set(triangles.flat())
  assert.equal(vertices.size,b.mesh.length/2)
  assert.equal(triangles.length,vertices.size-2)
  let length=0, p=skinPoint(b.mesh,0)
  for(let i=1;i<=32;i++) {
    const next=skinPoint(b.mesh,i/32)
    length+=Math.hypot(next.x-p.x,next.y-p.y);p=next
  }
  assert.ok(Math.abs(length-bodyLength)<1e-6)
  b.edit({kind:'release'})
  for(let i=0;i<120;i++){b.actuate(fixedStep,{amplitude:0,frequency:0});b.integrate(fixedStep)}
  assert.ok(Math.abs(b.q[2])<.001)
})

test('a grazing tail beat bends the tip instead of pushing the body off the wall', () => {
  const f = new Fluid(200, 100), b = f.swimmer
  b.angle = -.24
  b.updateWorld()
  b.y += .005 - skinPoint(b.mesh, 1).y
  b.updateWorld()
  const start = b.y
  run(f, 12, swimDefaults, .02)
  assert.ok(Math.abs(b.y - start) < .1)
  assert.ok(Math.abs(b.q[3]) > .4)
  assert.ok(b.mesh.every((v, i) => i % 2 === 0 || v >= -1e-7))

  b.edit({ kind: 'move', dx: 0, dy: 20 })
  run(f, 60, { amplitude: 0, frequency: 0 })
  assert.ok(Math.abs(b.q[3]) < .005)
})

test('a straight tail yields end-on while the nose remains a firm contact', () => {
  for (const tailFirst of [true, false]) {
    const b = new Tadpole(32, 18)
    b.angle = tailFirst ? 0 : Math.PI
    b.updateWorld()
    b.x += b.width - skinPoint(b.mesh, tailFirst ? 1 : 0).x - .005
    b.vx = 1
    b.integrate(fixedStep)
    assert.ok(b.mesh.every((v, i) => i % 2 || v <= b.width + 1e-7))
    if (tailFirst) assert.ok(Math.abs(b.q[3]) > .01)
    else {
      assert.equal(b.q[3], 0)
      assert.ok(Math.abs(b.vx) < .001)
    }
  }
})

test('contact, strong beats and repositioning keep the mesh within the tank', () => {
  for (const [w,h] of [[32,18],[15,300],[300,15]]) {
    const f = new Fluid(w,h),b=f.swimmer
    b.edit({kind:'move',dx:1000,dy:-1000})
    b.edit({kind:'rotate',delta:1.25})
    for (let n=0;n<125;n++) {
      f.step(fixedStep, n<60 ? 0 : 1, {amplitude:80,frequency:5})
      assert.ok(b.mesh.every((v,i)=>v>=-1e-7 && v<=(i%2?h:w)+1e-7))
    }
  }
})

test('display fields preserve physical velocity, signed curl and relative pressure', async () => {
  const { packField, fixedStep } = await import('../src/sim/fields.js')
  const f = stillTank()
  for (let j = 0; j <= f.ny; j++) for (let i = 0; i <= f.nx; i++) {
    const k = j * f.stride + i
    f.u[k] = -(j + .5) * f.dy
    f.v[k] = (i + .5) * f.dx
    f.p[k] = fixedStep * (50 + i)
    f.pressureStep[k] = fixedStep * j
  }
  const buffer = new ArrayBuffer(f.nx * f.ny * 16)
  const field = packField(f, buffer)
  assert.equal(field.buffer, buffer)
  const i = 22, j = 15, offset = 4 * (j * f.nx + i)
  assert.ok(Math.abs(field[offset] + (j + .5) * f.dy) < .001)
  assert.ok(Math.abs(field[offset+1] - (i + .5) * f.dx) < .001)
  assert.ok(Math.abs(field[offset+2] - 2) < .001)
  assert.ok(field[offset+3] < 0 && field.at(-1) > 0)
  assert.ok(field[offset+3] < field[offset + 4*f.nx+3])
  assert.ok(field.every(Number.isFinite))
})
