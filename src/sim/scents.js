// Concentrations share the fluid's cell centres. The two interleaved
// channels are independent, including where opposing plumes overlap.
export const sourceRadius = .16 // cm
export const defaultDiffusion = .6 // cm²/s
export const maxDiffusion = 10 // cm²/s
// Use the same fixed scale for both receptors and the scent map.
export const halfResponse = .12
export const scentResponse = concentration => concentration / (concentration + halfResponse)
const emission = 1.4
const decay = .16 // 1/s

// Grid coordinates are relative to the centre of the first cell.
export function sampleScents(values, nx, ny, x, y, out) {
  x = Math.max(0, Math.min(nx - 1, x))
  y = Math.max(0, Math.min(ny - 1, y))
  const i = Math.min(Math.floor(x), nx - 2), j = Math.min(Math.floor(y), ny - 2)
  const a = 2 * (j * nx + i), b = a + 2 * nx, tx = x - i, ty = y - j
  for (let c = 0; c < 2; c++) {
    const top = values[a + c] + tx * (values[a + c + 2] - values[a + c])
    const bottom = values[b + c] + tx * (values[b + c + 2] - values[b + c])
    const value = top + ty * (bottom - top)
    if (c === 0) out.food = value
    else out.threat = value
  }
  return out
}

// Solve one implicit diffusion step along rows or columns. Both scent
// channels use the same tridiagonal matrix and no-flux boundary conditions.
function diffuseAxis(field, size, stride, lines, lineStride, alpha, inverse) {
  // Thomas algorithm. The end cells have only one neighbour.
  inverse[0] = 1 / (1 + alpha)
  for (let i = 1; i < size; i++) {
    const diagonal = i === size - 1 ? 1 + alpha : 1 + 2 * alpha
    inverse[i] = 1 / (diagonal - alpha * alpha * inverse[i - 1])
  }
  for (let line = 0; line < lines; line++) {
    let k = line * lineStride
    field[k] *= inverse[0]
    field[k + 1] *= inverse[0]
    for (let i = 1; i < size; i++) {
      k += stride
      field[k] = (field[k] + alpha * field[k - stride]) * inverse[i]
      field[k + 1] = (field[k + 1] + alpha * field[k + 1 - stride]) * inverse[i]
    }
    for (let i = size - 2; i >= 0; i--) {
      k -= stride
      const gain = alpha * inverse[i]
      field[k] += gain * field[k + stride]
      field[k + 1] += gain * field[k + 1 + stride]
    }
  }
}

export class Scents {
  constructor(nx, ny) {
    this.sources = []
    this.values = new Float32Array(2 * nx * ny)
    this.scratch = new Float32Array(this.values.length)
    this.inverse = new Float64Array(Math.max(nx, ny))
    this.active = false
  }

  clear() {
    this.sources.length = 0
    this.clearField()
  }

  clearField() {
    this.values.fill(0)
    this.active = false
  }

  emit({ nx, ny, dx, dy }, dt, strength) {
    // Distribute the emitted mass between the four closest centres.
    const amount = emission * strength * dt / (dx * dy)
    for (const point of this.sources) {
      const x = Math.max(0, Math.min(nx - 1, point.x / dx - .5))
      const y = Math.max(0, Math.min(ny - 1, point.y / dy - .5))
      const i = Math.min(nx - 2, Math.floor(x)), j = Math.min(ny - 2, Math.floor(y))
      const k = 2 * (j * nx + i) + (point.type === 'food' ? 0 : 1)
      const tx = x - i, ty = y - j
      this.values[k] += amount * (1 - tx) * (1 - ty)
      this.values[k + 2] += amount * tx * (1 - ty)
      this.values[k + 2 * nx] += amount * (1 - tx) * ty
      this.values[k + 2 * nx + 2] += amount * tx * ty
    }
  }

  step(fluid, dt, diffusion = defaultDiffusion, strength = 1) {
    const emitting = strength > 0 && this.sources.length > 0
    if (!this.active && !emitting) return
    const { nx, ny, dx, dy, u, v, stride } = fluid
    const row = 2 * nx, keep = Math.exp(-decay * dt)
    const sx = .5 * dt / dx, sy = .5 * dt / dy
    let src = this.values, dest = this.scratch, peak = 0
    // Trace backwards using the projected velocity at each cell centre.
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const face = j * stride + i, k = j * row + 2 * i
      const x = Math.max(0, Math.min(nx - 1, i - sx * (u[face] + u[face + 1])))
      const y = Math.max(0, Math.min(ny - 1, j - sy * (v[face] + v[face + stride])))
      const col = Math.min(nx - 2, Math.floor(x)), line = Math.min(ny - 2, Math.floor(y))
      const tx = x - col, ty = y - line
      for (let c = 0; c < 2; c++) {
        const a = line * row + 2 * col + c
        const top = src[a] + tx * (src[a + 2] - src[a])
        const bottom = src[a + row] + tx * (src[a + row + 2] - src[a + row])
        dest[k + c] = keep * (top + ty * (bottom - top))
      }
      peak = Math.max(peak, dest[k], dest[k + 1])
    }
    if (!emitting && peak < 1e-6) { this.clearField(); return }
    this.active = true
    // Split the diffusion step to keep all stencil weights non-negative.
    // Mirroring the edge cell imposes zero flux through each wall.
    const ax = diffusion * dt / (dx * dx), ay = diffusion * dt / (dy * dy)
    const passes = Math.ceil((ax + ay) / .45)
    if (passes > 8) {
      // Bound the cost at high diffusivity with two implicit half steps.
      for (let n = 0; n < 2; n++) {
        diffuseAxis(dest, nx, 2, ny, row, ax / 2, this.inverse)
        diffuseAxis(dest, ny, row, nx, 2, ay / 2, this.inverse)
      }
    } else for (let n = 0; n < passes; n++) {
      const tmp = src; src = dest; dest = tmp
      const rx = ax / passes, ry = ay / passes, mid = 1 - 2 * (rx + ry)
      for (let j = 0; j < ny; j++) {
        const up = j ? row : 0, down = j < ny - 1 ? row : 0
        for (let k = j * row, end = k + row; k < end; k++) {
          const left = k >= j * row + 2 ? k - 2 : k
          const right = k < end - 2 ? k + 2 : k
          dest[k] = mid * src[k] + rx * (src[left] + src[right]) + ry * (src[k - up] + src[k + down])
        }
      }
    }
    this.values = dest
    this.scratch = src
    if (emitting) this.emit(fluid, dt, strength)
  }
}
