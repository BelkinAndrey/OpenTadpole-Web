import { clamp } from './fluid.js'
import { speedRange, waterSize } from './fields.js'
import { rampPixels, seedPigment } from './pigment.js'
import { sampleScents, scentResponse } from './scents.js'

function drawScent(data, offset, { nx, ny, scent }, x, y, sample) {
  let food = 0, threat = 0
  if (scent) {
    sampleScents(scent, nx, ny, x, y, sample)
    food = scentResponse(sample.food)
    threat = scentResponse(sample.threat)
  }
  data[offset] = 11 + 12 * food + 212 * threat
  data[offset + 1] = 27 + 179 * food + 35 * threat
  data[offset + 2] = 37 + 78 * food + 33 * threat
}

function sampleInk(ink, w, h, x, y, target, offset) {
  x = clamp(x, 0, w - 1)
  y = clamp(y, 0, h - 1)
  const col = Math.min(Math.floor(x), w - 2), row = Math.min(Math.floor(y), h - 2)
  const b = 4 * (row * w + col), tx = x - col, ty = y - row
  for (let c = 0; c < 3; c++) {
    const top = ink[b + c] + tx * (ink[b + 4 + c] - ink[b + c])
    const bot = ink[b + 4 * w + c] + tx * (ink[b + 4 * w + 4 + c] - ink[b + 4 * w + c])
    target[offset + c] = top + (bot - top) * ty
  }
}

export class CanvasWater {
  constructor(canvas, scene) {
    this.canvas = canvas
    this.scene = scene
    this.ctx = canvas.getContext('2d', { alpha: false })
    this.setScale(1)
    this.ramps = {}
    for (const mode of ['water', 'speed', 'curl', 'pressure']) this.ramps[mode] = rampPixels(mode)
    this.light = Array.from({ length: 256 }, (_, i) => Math.min(255, 255 * (1 - Math.exp((-2.15 * i) / 255))))
  }
  setScale(scale) {
    const { width: w, height: h, pixelsPerCell } = waterSize(this.scene, scale, false)
    if (this.ink) {
      const resized = new Float32Array(w * h * 4)
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
        sampleInk(this.ink, this.w, this.h, (i + .5) * this.w / w - .5,
          (j + .5) * this.h / h - .5, resized, 4 * (j * w + i))
      }
      this.ink = resized
    } else {
      this.ink = Float32Array.from(seedPigment(w, h, this.scene.width / this.scene.height))
    }
    this.scale = scale
    this.pixelsPerCell = pixelsPerCell
    this.w = this.canvas.width = w
    this.h = this.canvas.height = h
    this.back = new Float32Array(this.ink.length)
    this.image = this.ctx.createImageData(w, h)
  }
  update(field, dt, strokes) {
    this.field = field
    const { w, h, scene, ink, back, pixelsPerCell } = this
    if (dt) {
      for (let j = 0; j < h; j++)
        for (let i = 0; i < w; i++) {
          const a = 4 * (j * w + i),
            k = 4 * (Math.floor(j / pixelsPerCell) * scene.nx + Math.floor(i / pixelsPerCell))
          const x = i - (dt * field[k] * w) / scene.width
          const y = j - (dt * field[k + 1] * h) / scene.height
          sampleInk(ink, w, h, x, y, back, a)
        }
      this.ink = back
      this.back = ink
    }
    for (const m of strokes) this.splat(m)
  }
  splat(m) {
    const { w, h, scene } = this,
      sx = w / scene.width,
      sy = h / scene.height
    const x0 = Math.max(0, Math.floor((Math.min(m.x, m.ex) - m.radius) * sx))
    const y0 = Math.max(0, Math.floor((Math.min(m.y, m.ey) - m.radius) * sy))
    const x1 = Math.min(w, Math.ceil((Math.max(m.x, m.ex) + m.radius) * sx))
    const y1 = Math.min(h, Math.ceil((Math.max(m.y, m.ey) + m.radius) * sy))
    const dx = m.ex - m.x,
      dy = m.ey - m.y,
      len = dx * dx + dy * dy
    for (let j = y0; j < y1; j++)
      for (let i = x0; i < x1; i++) {
        const ax = (i + 0.5) / sx - m.x,
          ay = (j + 0.5) / sy - m.y,
          t = clamp((ax * dx + ay * dy) / Math.max(0.0001, len), 0, 1)
        const a = 0.78 * Math.exp((-7 * ((ax - t * dx) ** 2 + (ay - t * dy) ** 2)) / m.radius ** 2)
        const k = 4 * (j * w + i)
        for (let c = 0; c < 3; c++) this.ink[k + c] += a * (255 * m.color[c] - this.ink[k + c])
      }
  }
  draw(mode, lines) {
    const { ctx, image, w, h, field, ink, scene, pixelsPerCell } = this,
      data = image.data,
      ramp = this.ramps[mode]
    const max = speedRange(scene.width, scene.height)
    const sample = { food: 0, threat: 0 }
    for (let j = 0; j < h; j++)
      for (let i = 0; i < w; i++) {
        const a = 4 * (j * w + i),
          k = 4 * (Math.floor(j / pixelsPerCell) * scene.nx + Math.floor(i / pixelsPerCell))
        if (mode === 'scent') {
          drawScent(data, a, scene, (i + .5) / pixelsPerCell - .5, (j + .5) / pixelsPerCell - .5, sample)
        } else if (mode === 'ink') {
          data[a] = 5 + this.light[ink[a] | 0]
          data[a + 1] = 12 + this.light[ink[a + 1] | 0]
          data[a + 2] = 21 + this.light[ink[a + 2] | 0]
        } else {
          const t =
            mode === 'water' ? .85*(1-Math.exp(-.42*Math.hypot(field[k],field[k+1])/max-.048*Math.abs(field[k+2]))) : mode === 'speed'
              ? Math.hypot(field[k], field[k + 1]) / max
              : 0.5 + 0.5 * (mode === 'curl' ? field[k + 2] / 1.5 : field[k + 3])
          const index = 4 * Math.round(255 * clamp(t, 0, 1))
          data[a] = ramp[index]
          data[a + 1] = ramp[index + 1]
          data[a + 2] = ramp[index + 2]
        }
        data[a + 3] = 255
      }
    ctx.putImageData(image, 0, 0)
    if (!lines) return
    ctx.beginPath()
    for (let n = 0; n < 280; n++) {
      let x = ((n * 0.618033 + 0.21) % 1) * w,
        y = ((n * 0.754878 + 0.52) % 1) * h
      ctx.moveTo(x, y)
      for (let s = 0; s < 9; s++) {
        const k = 4 * (Math.floor(y / pixelsPerCell) * scene.nx + Math.floor(x / pixelsPerCell))
        x += (0.085 * field[k] * w) / scene.width
        y += (0.085 * field[k + 1] * h) / scene.height
        if (x < 0 || y < 0 || x >= w || y >= h) break
        ctx.lineTo(x, y)
      }
    }
    ctx.strokeStyle = '#c1ffff49'
    ctx.lineWidth = 0.48
    ctx.stroke()
  }
  dispose() {}
}
