import { Tadpole, bodyLength, swimDefaults } from './tadpole.js'
import { Habitat } from './habitat.js'
import { gridSize } from './fields.js'
import { Scents, sourceRadius } from './scents.js'

export const clamp = (x, min, max) => Math.max(min, Math.min(max, x))

// Face-centred velocities on a staggered grid. Distances are in centimetres.
export class Fluid {
  constructor(width, height, habitat, random) {
    this.width = width; this.height = height
    Object.assign(this, gridSize(width, height))
    this.dx = width / this.nx; this.dy = height / this.ny
    this.stride = this.nx + 1
    const count = this.stride * (this.ny + 1)
    for (const key of ['u', 'v', 'u0', 'v0', 'p', 'pressureStep', 'weight', 'rhs']) this[key] = new Float32Array(count)
    this.openU = new Uint8Array(count); this.openV = new Uint8Array(count)
    this.swimmer = new Tadpole(width,height)
    this.scents = new Scents(this.nx, this.ny)
    this.habitat = new Habitat(this.swimmer, this.scents, habitat, random)
    this.elapsed = 0
    this.boundaries()
  }

  sample(field, gx, gy, xmax, ymax) {
    gx = clamp(gx, 0, xmax); gy = clamp(gy, 0, ymax)
    const i = Math.floor(gx), j = Math.floor(gy), fx = gx - i, fy = gy - j
    const a = i + j * this.stride, b = a + (i < xmax ? 1 : 0)
    const row = j < ymax ? this.stride : 0
    return (field[a] * (1 - fx) + field[b] * fx) * (1 - fy) +
      (field[a + row] * (1 - fx) + field[b + row] * fx) * fy
  }
  velX(x, y) { return this.sample(this.u, x / this.dx, y / this.dy - .5, this.nx, this.ny - 1) }
  velY(x, y) { return this.sample(this.v, x / this.dx - .5, y / this.dy, this.nx - 1, this.ny) }

  boundaries() {
    const { nx, ny, stride: s, dx, dy } = this
    for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) {
      const k=j*s+i
      this.openU[k]=i>0 && i<nx && j<ny
      this.openV[k]=j>0 && j<ny && i<nx
    }
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const k = j * s + i
      const w = (this.openU[k] + this.openU[k + 1]) / (dx * dx) +
        (this.openV[k] + this.openV[k + s]) / (dy * dy)
      this.weight[k] = w ? 1 / w : 0
    }
  }

  project(iterations) {
    const { u, v, nx, ny, stride: s, weight, p, rhs } = this
    const rx = 1 / this.dx, ry = 1 / this.dy
    const ax = rx * rx, ay = ry * ry
    p.fill(0)
    // Solve for pressure impulse first so each face is written only once.
    for (let j = 0; j < ny; j++) for (let k = j * s, end = k + nx; k < end; k++) {
      rhs[k] = (u[k] - u[k + 1]) * rx + (v[k] - v[k + s]) * ry
    }
    // Red-black SOR. Finish with one full and one half sweep to spread
    // the residual divergence evenly across both colours.
    for (let n = 0; n < iterations; n++) for (let color = 0; color < 2; color++) {
      const omega = n < iterations - 1 ? 1.75 : (color ? .5 : 1)
      for (let j = 0; j < ny; j++) for (let k = j * s + ((j + color) & 1), end = j * s + nx; k < end; k += 2) {
        // The extra column and row stay zero. The diagonal weight counts only open faces.
        const horizontal = p[k + 1] + (k ? p[k - 1] : 0)
        const vertical = p[k + s] + (j ? p[k - s] : 0)
        p[k] = omega * weight[k] * (rhs[k] + ax * horizontal + ay * vertical) + (1 - omega) * p[k]
      }
    }
    for (let j = 0; j < ny; j++) for (let k = j * s, end = k + nx; k < end; k++) {
      if (k > j * s) u[k] += rx * (p[k - 1] - p[k])
      if (j) v[k] += ry * (p[k - s] - p[k])
    }
  }

  diffuse(field, source, mask, ax, ay) {
    if (!ax && !ay) return
    const { stride: s, nx, ny } = this
    const inverse = 1 / (1 + 2 * ax + 2 * ay)
    source.set(field)
    for (let n = 0; n < 4; n++) for (let color = 0; color < 2; color++) {
      for (let j = 0; j < ny; j++) for (let i = (j + color) & 1; i < nx; i += 2) {
        const k = j * s + i
        if (!mask[k]) continue
        const l = i ? field[k - 1] : field[k], t = j ? field[k - s] : field[k]
        field[k] = (source[k] + ax * (l + field[k + 1]) + ay * (t + field[k + s])) * inverse
      }
    }
  }

  deposit(x,y,vx,vy) {
    // Adjoint of the bilinear interpolation used by velX/velY. Walls absorb
    // the portion of a normal impulse falling on a fixed face.
    const scatter=(array,mask,gx,gy,xmax,ymax,amount)=>{
      gx=clamp(gx,0,xmax); gy=clamp(gy,0,ymax)
      const i=Math.floor(gx),j=Math.floor(gy),tx=gx-i,ty=gy-j
      for(let b=0;b<=1;b++) for(let a=0;a<=1;a++){
        const k=Math.min(j+b,ymax)*this.stride+Math.min(i+a,xmax)
        array[k]+=amount*mask[k]*(a?tx:1-tx)*(b?ty:1-ty)
      }
    }
    scatter(this.u,this.openU,x/this.dx,y/this.dy-.5,this.nx,this.ny-1,vx)
    scatter(this.v,this.openV,x/this.dx-.5,y/this.dy,this.nx-1,this.ny,vy)
  }

  edit(action) {
    if (action.kind === 'clearSources') return this.habitat.clear()
    if (action.kind === 'source') {
      if (action.x < 0 || action.x > this.width || action.y < 0 || action.y > this.height) return
      this.habitat.toggle(action)
    } else {
      // Check intermediate poses during fast dragging, even while paused.
      const distance = action.kind === 'move' ? Math.hypot(action.dx, action.dy)
        : action.kind === 'rotate' ? bodyLength * Math.abs(action.delta) : 0
      if (distance > sourceRadius && this.scents.sources.length) {
        const n = Math.ceil(distance / sourceRadius)
        const part = action.kind === 'move' ? { kind: 'move', dx: action.dx / n, dy: action.dy / n }
          : { kind: 'rotate', delta: action.delta / n }
        for (let i = 0; i < n; i++) {
          this.swimmer.edit(part)
          this.habitat.contacts()
        }
        return
      }
      this.swimmer.edit(action)
    }
    this.habitat.contacts()
  }

  step(dt, viscosity, controls=swimDefaults, diffusion, scentStrength) {
    this.swimmer.actuate(dt,controls)
    this.swimmer.couple(this,dt,viscosity)
    const { nx, ny, stride: s, dx, dy, u, v, u0, v0 } = this
    this.diffuse(u, u0, this.openU, dt * viscosity / dx ** 2, dt * viscosity / dy ** 2)
    this.diffuse(v, v0, this.openV, dt * viscosity / dx ** 2, dt * viscosity / dy ** 2)
    this.project(12)
    this.pressureStep.set(this.p)
    u0.set(u); v0.set(v)
    for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) {
      const k = j * s + i
      if (this.openU[k]) {
        const vy = (v0[k - 1] + v0[k] + v0[k + s - 1] + v0[k + s]) * .25
        u[k] = this.sample(u0, i - dt * u0[k] / dx, j - dt * vy / dy, nx, ny - 1)
      }
      if (this.openV[k]) {
        const vx = (u0[k - s] + u0[k - s + 1] + u0[k] + u0[k + 1]) * .25
        v[k] = this.sample(v0, i - dt * vx / dx, j - dt * v0[k] / dy, nx - 1, ny)
      }
    }
    this.project(18)
    this.swimmer.integrate(dt)
    this.habitat.step(dt, controls)
    this.scents.step(this, dt, diffusion, scentStrength)
    this.elapsed += dt
  }

  push(x, y, vx, vy, radius, strength) {
    const { nx, ny, dx, dy, stride: s } = this
    const imin = Math.max(0, Math.floor((x - radius) / dx)), imax = Math.min(nx, Math.ceil((x + radius) / dx))
    const jmin = Math.max(0, Math.floor((y - radius) / dy)), jmax = Math.min(ny, Math.ceil((y + radius) / dy))
    const limit = Math.min(this.width, this.height) * 2
    for (let j = jmin; j <= jmax; j++) for (let i = imin; i <= imax; i++) {
      const k = j * s + i
      const r2 = ((i * dx - x) ** 2 + (j * dy - y) ** 2) / radius ** 2
      const w = Math.max(0, 1 - r2) ** 2 * strength
      if (this.openU[k]) this.u[k] = clamp(this.u[k] + vx * w, -limit, limit)
      if (this.openV[k]) this.v[k] = clamp(this.v[k] + vy * w, -limit, limit)
    }
  }
}
