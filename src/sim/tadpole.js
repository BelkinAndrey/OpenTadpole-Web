import { sampleScents, scentResponse } from './scents.js'

// A continuous triangulated strip around an inextensible elastic midline.
// The material coordinate runs from the snout (0) to the tail tip (1).
// Half-widths in thousandths of the straight body length, sampled from
// the dorsal silhouette. Space the first four rings closer near the snout.
const halfWidths = [
  0, 31, 56, 76, 92, 94, 90, 85, 80, 72, 55, 37, 35, 32, 29, 27, 25, 23, 21, 19, 17, 15, 13.5, 12, 10.5, 9.2,
  8, 6.8, 5.6, 4.4, 3.2, 1.8, 0,
]
const sections = halfWidths.length - 1
const vertexCount = 2 * sections
export const swimDefaults = { amplitude: 52, frequency: 2, balance: 0 }
export const defaultReceptorContrast = 4
export const bodyLength = 6.4
const bound = (x, lo, hi) => Math.max(lo, Math.min(hi, x))
export const swingOffset = (amplitude, balance = 0) => amplitude * bound(balance / 100, -1, 1)
// The last mode is passive. Its curvature grows towards the thin end.
const flexStart = .58
const flex = 3
const maxFlex = 1.65
const stiffnesses = [1750, 1750, 160, 105]
const basis = (s) => {
  const u = bound((s - 0.19) / 0.81, 0, 1)
  const distal = bound((s - flexStart) / (1 - flexStart), 0, 1)
  return [u ** 0.87 * Math.cos(4.85 * u), u ** 0.87 * Math.sin(4.85 * u), u ** 0.75, distal ** 1.5]
}
const position = (i) => (i < 4 ? (i * i) / 4 : i) / sections
const stations = halfWidths.map((width, i) => {
  const s = position(i)
  const step = i ? s - position(i - 1) : 0
  return { s, step, halfWidth: (bodyLength * width) / 1000, basis: basis(s), mid: basis(s - step / 2) }
})
const lowerIndex = (i) => (vertexCount - i) % vertexCount
export const triangles = []
for (let i = 0; i < sections; i++) {
  if (i) triangles.push([i, lowerIndex(i), i + 1])
  if (i + 1 < sections) triangles.push([lowerIndex(i), lowerIndex(i + 1), i + 1])
}
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]

export function shape(q) {
  const mesh = new Float64Array(2 * vertexCount)
  let x = 0,
    y = 0
  stations.forEach((station, i) => {
    if (i) {
      const theta = dot(station.mid, q)
      x += Math.cos(theta) * bodyLength * station.step
      y += Math.sin(theta) * bodyLength * station.step
    }
    const a = dot(station.basis, q),
      ox = -station.halfWidth * Math.sin(a),
      oy = station.halfWidth * Math.cos(a)
    const b = 2 * lowerIndex(i)
    mesh[2 * i] = x + ox
    mesh[2 * i + 1] = y + oy
    mesh[b] = x - ox
    mesh[b + 1] = y - oy
  })
  return mesh
}

const masses = new Float64Array(vertexCount)
const rest = shape([0, 0, 0, 0])
for (const [a, b, c] of triangles) {
  const cross =
    (rest[2 * b] - rest[2 * a]) * (rest[2 * c + 1] - rest[2 * a + 1]) -
    (rest[2 * b + 1] - rest[2 * a + 1]) * (rest[2 * c] - rest[2 * a])
  for (const i of [a, b, c]) masses[i] += (Math.abs(cross) * 0.5 * 1.04) / 3
}
const mass = masses.reduce((sum, m) => sum + m, 0)
function centeredShape(q) {
  const mesh = shape(q)
  let x = 0,
    y = 0
  for (let i = 0; i < vertexCount; i++) {
    x += masses[i] * mesh[2 * i]
    y += masses[i] * mesh[2 * i + 1]
  }
  for (let i = 0; i < vertexCount; i++) {
    mesh[2 * i] -= x / mass
    mesh[2 * i + 1] -= y / mass
  }
  return mesh
}

// Interpolate the same surface the solver uses to position skin details and mouse handles.
export function skinPoint(mesh, s, side = 0) {
  const at = bound(s, 0, 1)
  const z = at * sections
  const i = Math.min(sections - 1, Math.floor(z < 4 ? Math.sqrt(4 * z) : z))
  const t = (at - stations[i].s) / stations[i + 1].step
  const w = (side + 1) * 0.5
  const coord = (k) => {
    const a = w * mesh[2 * i + k] + (1 - w) * mesh[2 * lowerIndex(i) + k]
    const b = w * mesh[2 * (i + 1) + k] + (1 - w) * mesh[2 * lowerIndex(i + 1) + k]
    return a + (b - a) * t
  }
  return { x: coord(0), y: coord(1) }
}
export function hitStation(mesh, x, y, pad) {
  if (!mesh) return null
  let best = Infinity,
    hit = null
  for (let i = 0; i <= sections; i++) {
    const s = stations[i].s,
      p = skinPoint(mesh, s),
      d = Math.hypot(x - p.x, y - p.y)
    if (d <= stations[i].halfWidth + pad && d < best) {
      best = d
      hit = s
    }
  }
  return hit
}

export class Tadpole {
  constructor(width, height) {
    this.width = width
    this.height = height
    this.x = 0.37 * width
    this.y = 0.51 * height
    this.angle = Math.PI - 0.055
    this.vx = 0
    this.vy = 0
    this.momentum = 0
    this.phase = 0
    this.q = [0, 0, 0, 0]
    this.rate = [0, 0, 0, 0]
    this.held = false
    this.mesh = new Float64Array(2 * vertexCount)
    this.updateGeometry()
  }
  updateGeometry() {
    this.local = centeredShape(this.q)
    const base = this.local,
      jac = [],
      rotation = [],
      effectiveMass = []
    let inertia = 0
    for (let i = 0; i < vertexCount; i++) inertia += masses[i] * (base[2 * i] ** 2 + base[2 * i + 1] ** 2)
    // Remove rigid translation and rotation from each elastic mode. A tail beat
    // produces internal recoil while conserving total linear and angular momentum.
    for (let k = 0; k < this.q.length; k++) {
      const perturbed = this.q.slice()
      perturbed[k] += 0.0001
      const d = centeredShape(perturbed)
      let angular = 0,
        modalMass = 0
      for (let j = 0; j < d.length; j++) d[j] = (d[j] - base[j]) / 0.0001
      for (let i = 0; i < vertexCount; i++)
        angular += masses[i] * (base[2 * i] * d[2 * i + 1] - base[2 * i + 1] * d[2 * i])
      const r = angular / inertia
      for (let i = 0; i < vertexCount; i++) {
        d[2 * i] += r * base[2 * i + 1]
        d[2 * i + 1] -= r * base[2 * i]
        modalMass += masses[i] * (d[2 * i] ** 2 + d[2 * i + 1] ** 2)
      }
      jac.push(d)
      rotation.push(r)
      effectiveMass.push(modalMass)
    }
    Object.assign(this, { jac, rotation, effectiveMass, inertia })
    this.updateWorld()
  }
  updateWorld() {
    const c = Math.cos(this.angle),
      s = Math.sin(this.angle)
    for (let i = 0; i < this.mesh.length; i += 2) {
      const x = this.local[i],
        y = this.local[i + 1]
      this.mesh[i] = this.x + c * x - s * y
      this.mesh[i + 1] = this.y + s * x + c * y
    }
  }
  readReceptors({ scents, nx, ny, dx, dy }, contrast = defaultReceptorContrast) {
    // The mesh runs from snout to tail in a y-down world, so positive
    // transverse coordinates are on the animal's anatomical left.
    const read = side => {
      const p = skinPoint(this.mesh, stations[2].s, side)
      return sampleScents(scents.values, nx, ny, p.x / dx - .5, p.y / dy - .5, { ...p, response: {} })
    }
    const left = read(1), right = read(-1)
    for (const odor of ['food', 'threat']) {
      const l = scentResponse(left[odor]), r = scentResponse(right[odor])
      // Boost small differences while preserving the mean. As either side
      // approaches 0 or 1, ease the gain back to unity to avoid clipping.
      const span = Math.min(l + r, 2 - l - r)
      const gain = span > 0 ? contrast / (1 + (contrast - 1) * Math.abs(l - r) / span) : 1
      const shift = (l - r) * (gain - 1) / 2
      left.response[odor] = l + shift
      right.response[odor] = r - shift
    }
    return { left, right }
  }
  touchesSnout(x, y, radius) {
    // The first three cross sections lie ahead of the eyes and do not
    // bend. Test the disk against this cap in the head's local frame.
    const dx = x - this.mesh[0], dy = y - this.mesh[1]
    if (dx * dx + dy * dy > (1 + radius) ** 2) return false
    const c = Math.cos(this.angle), s = Math.sin(this.angle)
    const along = dx * c + dy * s, side = Math.abs(dy * c - dx * s)
    for (let i = 1; i <= 3; i++) {
      const a = stations[i - 1], b = stations[i]
      const u = along - a.s * bodyLength, v = side - a.halfWidth
      const w = b.step * bodyLength, h = b.halfWidth - a.halfWidth
      if (u >= 0 && u <= w && v * w <= u * h) return true
      const t = bound((u * w + v * h) / (w * w + h * h), 0, 1)
      if ((u - t * w) ** 2 + (v - t * h) ** 2 <= radius ** 2) return true
    }
    return false
  }
  touchesBody(x, y, radius) {
    // A disk can intersect an edge or lie entirely inside the silhouette.
    if ((x - this.x) ** 2 + (y - this.y) ** 2 > (bodyLength + radius) ** 2) return false
    const m = this.mesh
    let inside = false
    for (let i = 0, j = m.length - 2; i < m.length; j = i, i += 2) {
      const ax = m[j], ay = m[j + 1], dx = m[i] - ax, dy = m[i + 1] - ay
      const u = x - ax, v = y - ay
      const t = bound((u * dx + v * dy) / (dx * dx + dy * dy), 0, 1)
      if ((u - t * dx) ** 2 + (v - t * dy) ** 2 <= radius ** 2) return true
      if ((ay > y) !== (m[i + 1] > y) && u < v * dx / dy) inside = !inside
    }
    return inside
  }
  wallShift() {
    let minX = Infinity,
      minY = Infinity,
      maxX = -Infinity,
      maxY = -Infinity
    for (let i = 0; i < this.mesh.length; i += 2) {
      minX = Math.min(minX, this.mesh[i])
      maxX = Math.max(maxX, this.mesh[i])
      minY = Math.min(minY, this.mesh[i + 1])
      maxY = Math.max(maxY, this.mesh[i + 1])
    }
    const dx = Math.max(0, -minX) + Math.min(0, this.width - maxX)
    const dy = Math.max(0, -minY) + Math.min(0, this.height - maxY)
    return { dx, dy }
  }
  wallContact(shift, nx, ny, dynamic) {
    // Apply the wall impulse at the contacting vertex so an oblique
    // impact can turn the head or bend the tail.
    let edge = 0,
      min = Infinity
    for (let i = 0; i < this.mesh.length; i += 2) {
      const distance = nx * this.mesh[i] + ny * this.mesh[i + 1]
      if (distance < min) {
        min = distance
        edge = i
      }
    }
    const lever = (this.mesh[edge] - this.x) * ny - (this.mesh[edge + 1] - this.y) * nx
    const c = Math.cos(this.angle),
      s = Math.sin(this.angle)
    const modes = this.jac.map((d) => (c * nx + s * ny) * d[edge] + (-s * nx + c * ny) * d[edge + 1])
    const section = Math.min(edge / 2, vertexCount - edge / 2)
    const softTail = dynamic && section > flexStart * sections
    if (!softTail) modes[flex] = 0
    if (softTail && section === sections) {
      // A straight tail hitting end-on has zero first-order bending leverage.
      // For the s^1.5 mode, axial shortening is approximately L * q² / 8.
      const buckle = Math.sqrt(Math.abs(shift) * bodyLength * (1 - flexStart) / 8)
      if (Math.abs(modes[flex]) < buckle) modes[flex] = Math.sign(modes[flex] || 1) * buckle
    }
    const speed =
      nx * this.vx + ny * this.vy + (lever * this.momentum) / this.inertia + dot(modes, this.rate)
    let invMass = 1 / mass + (lever * lever) / this.inertia
    for (let k = 0; k < this.q.length; k++) invMass += modes[k] ** 2 / this.effectiveMass[k]
    if (speed < 0) {
      const impulse = -speed / invMass
      this.vx += (nx * impulse) / mass
      this.vy += (ny * impulse) / mass
      this.momentum += lever * impulse
      for (let k = 0; k < this.q.length; k++) this.rate[k] += (modes[k] * impulse) / this.effectiveMass[k]
    }

    // Use the same contact Jacobian for penetration as for velocity.
    // Let light tail sections yield before translating the whole body.
    if (softTail) {
      const correction = Math.abs(shift) / invMass
      const dq = modes.map((d, k) => bound(correction * d / this.effectiveMass[k], -.45, .45))
      dq[flex] = bound(this.q[flex] + dq[flex], -maxFlex, maxFlex) - this.q[flex]
      this.angle += correction * lever / this.inertia - dot(this.rotation, dq)
      for (let k = 0; k < this.q.length; k++) this.q[k] += dq[k]
      this.updateGeometry()
      return true
    }
    return false
  }
  confine(dynamic = false) {
    let { dx, dy } = this.wallShift()
    if (!dx && !dy) return
    if (!this.held) {
      // Only a physical step loads the passive spring. Dragging the whole
      // animal to the edge should not fold its tail or store up a kick.
      if (dx && this.wallContact(dx, Math.sign(dx), 0, dynamic)) ({ dx, dy } = this.wallShift())
      if (dy && this.wallContact(dy, 0, Math.sign(dy), dynamic)) ({ dx, dy } = this.wallShift())
    }
    // Clamp only residual penetration after deformation, without a second impulse.
    this.x += dx
    this.y += dy
    this.updateWorld()
  }
  edit(action) {
    if (action.kind === 'hold') {
      this.held = true
      this.vx = 0
      this.vy = 0
      this.momentum = 0
      this.rate.fill(0)
    }
    if (action.kind === 'release') this.held = false
    if (action.kind === 'move') {
      this.x += action.dx
      this.y += action.dy
    }
    if (action.kind === 'rotate') this.angle += action.delta
    if (action.kind === 'bend') {
      const nose = skinPoint(this.mesh, 0.14)
      for (let n = 0; n < 4; n++) {
        const point = skinPoint(this.mesh, action.s)
        this.q[2] += 0.001
        this.updateGeometry()
        const shifted = skinPoint(this.mesh, action.s),
          head = skinPoint(this.mesh, 0.14)
        const jx = (shifted.x - point.x - head.x + nose.x) / 0.001,
          jy = (shifted.y - point.y - head.y + nose.y) / 0.001
        const dq = ((action.x - point.x) * jx + (action.y - point.y) * jy) / (jx * jx + jy * jy + 0.002)
        this.q[2] = bound(this.q[2] - 0.001 + bound(dq, -0.45, 0.45), -2.2, 2.2)
        this.updateGeometry()
        const moved = skinPoint(this.mesh, 0.14)
        this.x += nose.x - moved.x
        this.y += nose.y - moved.y
        this.updateWorld()
      }
    }
    this.updateWorld()
    this.confine()
  }
  actuate(dt, controls) {
    if (this.held) return
    let target = controls.target
    if (!target) {
      this.phase = (this.phase + 2 * Math.PI * controls.frequency * dt) % (2 * Math.PI)
      const a = controls.frequency > 0 ? (controls.amplitude * Math.PI) / 180 : 0
      target = [a * Math.cos(this.phase), a * Math.sin(this.phase), -swingOffset(a, controls.balance)]
    }
    for (let k = 0; k < this.q.length; k++) {
      const stiffness = stiffnesses[k]
      const damping = (k === flex ? 2 : 1.25) * Math.sqrt(stiffness)
      this.rate[k] =
        (this.rate[k] + dt * stiffness * ((target[k] ?? 0) - this.q[k])) / (1 + dt * damping + dt * dt * stiffness)
    }
    this.updateWorld()
  }
  integrate(dt) {
    if (this.held) return
    this.x += dt * this.vx
    this.y += dt * this.vy
    this.angle += dt * (this.momentum / this.inertia - dot(this.rotation, this.rate))
    for (let k = 0; k < this.q.length; k++) this.q[k] += dt * this.rate[k]
    if (Math.abs(this.q[flex]) > maxFlex) {
      this.q[flex] = Math.sign(this.q[flex]) * maxFlex
      this.rate[flex] = 0
    }
    this.updateGeometry()
    this.confine(true)
  }
  couple(f, dt, viscosity) {
    const c = Math.cos(this.angle),
      s = Math.sin(this.angle),
      cellMass = f.dx * f.dy
    for (let i = 0; i < vertexCount; i++) {
      const a = 2 * i,
        b = 2 * ((i + 1) % vertexCount),
        dx = this.mesh[b] - this.mesh[a],
        dy = this.mesh[b + 1] - this.mesh[a + 1]
      const len = Math.hypot(dx, dy),
        tx = dx / len,
        ty = dy / len
      const x = 0.5 * (this.mesh[a] + this.mesh[b]),
        y = 0.5 * (this.mesh[a + 1] + this.mesh[b + 1])
      const rx = x - this.x,
        ry = y - this.y
      // Sequential impulses update both the fluid and all generalized body
      // velocities before the next surface marker is evaluated.
      for (let axis = 0; axis < 2; axis++) {
        const nx = axis ? tx : -ty,
          ny = axis ? ty : tx,
          lever = rx * ny - ry * nx
        const localX = c * nx + s * ny,
          localY = -s * nx + c * ny
        let velocity = this.vx * nx + this.vy * ny + (this.momentum / this.inertia) * lever
        let invMass = 1 / mass + (lever * lever) / this.inertia
        const mode = []
        for (let k = 0; k < this.q.length; k++) {
          const d = this.jac[k]
          mode[k] = 0.5 * ((d[a] + d[b]) * localX + (d[a + 1] + d[b + 1]) * localY)
          velocity += mode[k] * this.rate[k]
          // Active muscles carry ordinary water drag. The overload bend is
          // driven by solid contact only, but its motion still displaces water.
          if (k !== flex) invMass += (mode[k] * mode[k]) / this.effectiveMass[k]
        }
        const slip = velocity - f.velX(x, y) * nx - f.velY(x, y) * ny
        const drag = axis ? 0.3 + 2 * Math.sqrt(viscosity) + 0.05 * Math.abs(slip) : 22 + Math.abs(slip)
        const gain = dt * len * drag
        const impulse = (gain * slip) / (1 + gain * (1 / cellMass + (this.held ? 0 : invMass)))
        f.deposit(x, y, (nx * impulse) / cellMass, (ny * impulse) / cellMass)
        if (!this.held) {
          this.vx -= (nx * impulse) / mass
          this.vy -= (ny * impulse) / mass
          this.momentum -= lever * impulse
          for (let k = 0; k < flex; k++) this.rate[k] -= (mode[k] * impulse) / this.effectiveMass[k]
        }
      }
    }
  }
}
