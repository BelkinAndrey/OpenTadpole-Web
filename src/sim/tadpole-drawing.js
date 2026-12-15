import { randomStream } from '../neural/network.js'
import { bodyLength, skinPoint, triangles } from './tadpole.js'

// Smooth the polygon through its actual skin vertices. The inner outline
// follows the same cross-sections as the translucent edge of the tail.
export function outline(mesh, muscle = false) {
  const count = mesh.length / 2
  const tip = count / 2
  const path = new Path2D()
  const points = muscle ? mesh.slice() : mesh
  if (muscle) {
    for (let i = 1; i < tip; i++) {
      const taper = Math.max(0, (i / tip - 0.29) / 0.71)
      const inset = 0.23 * (1 - (1 - taper) ** 4)
      for (let k = 0; k < 2; k++) {
        const a = i * 2 + k,
          b = (count - i) * 2 + k
        const delta = inset * (mesh[b] - mesh[a])
        points[a] += delta
        points[b] -= delta
      }
    }
  }
  path.moveTo(points[0], points[1])
  for (let i = 0; i < count; i++) {
    const prev = 2 * ((i + count - 1) % count)
    const a = 2 * i,
      b = 2 * ((i + 1) % count),
      next = 2 * ((i + 2) % count)
    if (i === tip || i + 1 === tip) path.lineTo(points[b], points[b + 1])
    else
      path.bezierCurveTo(
        points[a] + (points[b] - points[prev]) / 6,
        points[a + 1] + (points[b + 1] - points[prev + 1]) / 6,
        points[b] - (points[next] - points[a]) / 6,
        points[b + 1] - (points[next + 1] - points[a + 1]) / 6,
        points[b],
        points[b + 1],
      )
  }
  path.closePath()
  return path
}

// Build the mottling once in head coordinates so fine flecks stay in place
// as the animal turns. Coarser patches and fine grain have different scales.
function pigmentLayer() {
  let seed = 94321
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
  const canvas = document.createElement('canvas')
  const w = 512,
    h = 256
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  const pixels = ctx.createImageData(w, h)
  const pattern = new Float32Array(w * h)
  for (const size of [32, 13, 5, 2]) {
    const cols = Math.ceil(w / size) + 1
    const noise = Float32Array.from({ length: cols * (Math.ceil(h / size) + 1) }, () => random() - 0.5)
    for (let y = 0; y < h; y++) {
      const row = Math.floor(y / size),
        ty = y / size - row
      for (let x = 0; x < w; x++) {
        const col = Math.floor(x / size),
          tx = x / size - col,
          k = row * cols + col
        const top = noise[k] * (1 - tx) + noise[k + 1] * tx
        const bottom = noise[k + cols] * (1 - tx) + noise[k + cols + 1] * tx
        pattern[y * w + x] += top * (1 - ty) + bottom * ty
      }
    }
  }
  for (let i = 0; i < pattern.length; i++) {
    const value = pattern[i] + 0.55 * (random() - 0.5)
    const fleck = random() < 0.014
    const light = value > 0 || fleck
    const k = i * 4
    pixels.data[k] = light ? 130 : 1
    pixels.data[k + 1] = light ? 132 : 2
    pixels.data[k + 2] = light ? 128 : 3
    const grain = light ? 33 * value ** 2 : -126 * value
    pixels.data[k + 3] = fleck ? 65 : grain
  }
  ctx.putImageData(pixels, 0, 0)
  return canvas
}

let mottling

function drawEye(ctx, mesh, side, facing) {
  const p = skinPoint(mesh, 0.094, side * 0.76)
  ctx.save()
  ctx.translate(p.x, p.y)
  ctx.rotate(facing + side * 0.28)
  ctx.scale(0.121, 0.084)
  const socket = ctx.createRadialGradient(0, 0, 0.28, 0, 0, 1.65)
  socket.addColorStop(0, '#040608')
  socket.addColorStop(0.38, '#101518')
  socket.addColorStop(0.52, '#484947')
  socket.addColorStop(0.67, '#25292ab3')
  socket.addColorStop(1, '#11131700')
  ctx.fillStyle = socket
  ctx.fillRect(-1.7, -1.7, 3.4, 3.4)
  ctx.fillStyle = '#010305'
  ctx.beginPath()
  ctx.ellipse(-0.07, 0, 0.81, 0.49, 0, 0, 2 * Math.PI)
  ctx.fill()
  ctx.strokeStyle = '#92b2b886'
  ctx.lineWidth = 0.075
  ctx.beginPath()
  ctx.ellipse(-0.08, 0.01, 0.8, 0.53, 0, 0.24, 2.45)
  ctx.stroke()
  ctx.fillStyle = '#bcc8b9ab'
  ctx.beginPath()
  ctx.ellipse(-0.4, 0.18, 0.09, 0.065, 0, 0, 2 * Math.PI)
  ctx.fill()
  ctx.restore()
}

// Keep a faint reflected highlight along the curved snout.
function headLayer() {
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 256
  const ctx = canvas.getContext('2d')
  ctx.translate(0, 128)
  ctx.scale(512 / 0.44, 512 / 0.44)
  ctx.save()
  ctx.translate(0.191, -0.004)
  ctx.scale(0.214, 0.11)
  const skin = ctx.createRadialGradient(0.1, -0.02, 0.08, 0, 0, 1.1)
  skin.addColorStop(0, '#030508')
  skin.addColorStop(0.46, '#06080a')
  skin.addColorStop(0.65, '#0b0d0f')
  skin.addColorStop(0.83, '#141719')
  skin.addColorStop(1, '#2b3032')
  ctx.fillStyle = skin
  ctx.fillRect(-1, -1.2, 2.3, 2.4)
  ctx.restore()
  ctx.globalCompositeOperation = 'destination-in'
  const fade = ctx.createLinearGradient(0.24, 0, 0.36, 0)
  fade.addColorStop(0, '#000')
  fade.addColorStop(1, 'transparent')
  ctx.fillStyle = fade
  ctx.fillRect(0, -0.11, 0.44, 0.22)
  return canvas
}

let head

function drawTail(ctx, mesh, contour) {
  ctx.fillStyle = '#06090db5'
  ctx.fill(contour)
  ctx.fillStyle = '#050709'
  ctx.fill(outline(mesh, true))
  // Fasten the grain to the flexible tail. Slight overlap between adjacent
  // strips keeps the stippling continuous on the outside of each bend.
  const sections = mesh.length / 4
  for (let i = Math.floor(sections * 0.375); i < sections; i++) {
    const a = skinPoint(mesh, i / sections)
    const b = skinPoint(mesh, (i + 1) / sections)
    const length = Math.hypot(b.x - a.x, b.y - a.y)
    ctx.save()
    ctx.translate(a.x, a.y)
    ctx.rotate(Math.atan2(b.y - a.y, b.x - a.x))
    ctx.globalAlpha = 0.68
    ctx.drawImage(mottling, (i % 16) * 30, 0, 37, 96, -0.12 * length, -0.32, 1.24 * length, 0.64)
    ctx.restore()
  }
}

// Both the portrait and the live mesh use the same pigment coordinates.
function drawPigmented(c, mesh, edge, {hue,accent,pattern}) {
  const random=randomStream(pattern)
  const pigment=(h,l,a=1)=>'hsla('+h+',65%,'+l+'%,'+a+')'
  function spot(p,r,color) {
    c.fillStyle=color;c.beginPath();c.arc(p.x,p.y,r,0,Math.PI*2);c.fill()
  }
  const muscle=outline(mesh,true)
  const head=skinPoint(mesh,.16)
  const tip=skinPoint(mesh,1)
  const gradient=c.createLinearGradient(mesh[0],mesh[1],tip.x,tip.y)
  gradient.addColorStop(0,pigment(hue,64))
  gradient.addColorStop(.31,pigment(hue,36))
  gradient.addColorStop(.5,pigment(accent,53))
  gradient.addColorStop(1,pigment(accent,76,.6))
  c.fillStyle=pigment(accent,65,.32)
  c.fill(edge)
  c.strokeStyle=pigment(accent,76,.68);c.lineWidth=.014;c.stroke(edge)
  c.fillStyle=gradient;c.fill(muscle)
  c.save()
  c.clip(muscle)
  const volume=c.createRadialGradient(head.x,head.y-.15,.04,head.x,head.y,.68)
  volume.addColorStop(0,pigment(hue,80,.38))
  volume.addColorStop(.68,pigment(hue,32,.16))
  volume.addColorStop(1,pigment(hue,6,.46))
  c.fillStyle=volume
  c.fillRect(head.x-1.3,head.y-1.4,2.4,2.8)
  const dark=pigment(hue,8,.35), light=pigment(accent,78,.75)
  for(let i=0;i<410;i++) {
    const s=.01+random()**1.7*.88
    const p=skinPoint(mesh,s,random()*1.94-.97)
    const size=(.01+random()**6*.083)*(1-s)
    spot(p,size,i%3 ? dark : light)
  }
  for(const side of [-1,1]) {
    c.beginPath()
    for(let i=0;i<60;i++) {
      const p=skinPoint(mesh,.23+i*.012,.26*side)
      c.lineTo(p.x,p.y)
    }
    c.lineWidth=.017;c.strokeStyle='#e3ffe890';c.stroke()
    const eye=skinPoint(mesh,.082,.65*side)
    spot(eye,.137,'#05141cb0')
    spot(eye,.105,pigment(accent,78))
    spot(eye,.082,'#06121c')
    spot({x:eye.x-.032,y:eye.y-.027},.024,'#fff')
  }
  c.restore()
}

function drawDark(ctx, mesh, contour, scale) {
  const axis = skinPoint(mesh, 0.16)
  const facing = Math.atan2(axis.y - mesh[1], axis.x - mesh[0])
  mottling ??= pigmentLayer()
  head ??= headLayer()
  ctx.save()
  ctx.clip(contour)
  drawTail(ctx, mesh, contour)

  ctx.save()
  ctx.translate(mesh[0], mesh[1])
  ctx.rotate(facing)
  ctx.scale(bodyLength, bodyLength)
  ctx.drawImage(head, 0, -0.11, 0.44, 0.22)
  ctx.restore()

  for (const side of [-1, 1]) {
    drawEye(ctx, mesh, side, facing)
    ctx.beginPath()
    for (let i = 0; i <= 32; i++) {
      const p = skinPoint(mesh, 0.34 + 0.02 * i, side * 0.54)
      if (i === 0) ctx.moveTo(p.x, p.y)
      else ctx.lineTo(p.x, p.y)
    }
    ctx.lineWidth = 0.009
    ctx.strokeStyle = side > 0 ? '#93a5ad30' : '#03060aa6'
    ctx.stroke()
  }
  ctx.save()
  ctx.translate(mesh[0], mesh[1])
  ctx.rotate(facing)
  ctx.scale(bodyLength, bodyLength)
  ctx.drawImage(mottling, 0, 0, 433, 256, 0, -0.11, 0.371, 0.22)
  ctx.restore()
  ctx.strokeStyle = '#a5b5bc6b'
  ctx.lineWidth = Math.max(0.009, 1.5 / scale)
  ctx.stroke(contour)
  ctx.restore()
}

export function drawTadpole(ctx, mesh, scale, showMesh, look) {
  const contour = outline(mesh)
  ctx.save()
  if (look) drawPigmented(ctx, mesh, contour, look)
  else drawDark(ctx, mesh, contour, scale)
  if (showMesh) {
    ctx.clip(contour)
    ctx.beginPath()
    for (const [a, b, c] of triangles) {
      ctx.moveTo(mesh[2 * a], mesh[2 * a + 1])
      ctx.lineTo(mesh[2 * b], mesh[2 * b + 1])
      ctx.lineTo(mesh[2 * c], mesh[2 * c + 1])
      ctx.closePath()
    }
    ctx.lineWidth = 0.65 / scale
    ctx.strokeStyle = '#b8ffdfb3'
    ctx.stroke()
  }
  ctx.restore()
}
