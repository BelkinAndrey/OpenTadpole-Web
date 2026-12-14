import test from 'node:test'
import assert from 'node:assert/strict'
import { gridSize, shaderScales, waterSize } from '../src/sim/fields.js'
import { CanvasWater } from '../src/sim/water-canvas.js'

test('shader resolutions preserve the field aspect and leave the physics grid unchanged', () => {
  const grid = gridSize(32, 18)
  for (const scale of shaderScales) {
    const { width, height } = waterSize(grid, scale, true)
    assert.equal(width, 864 * scale)
    assert.equal(height, 486 * scale)
    assert.deepEqual(grid, { nx: 144, ny: 81 })
  }
})

test('changing Canvas resolution resamples existing ink and keeps flow sampling aligned', () => {
  const scene = { width: 16, height: 12, nx: 16, ny: 12 }
  const ctx = { createImageData: (w, h) => ({ data: new Uint8ClampedArray(4 * w * h) }), putImageData() {} }
  const water = new CanvasWater({ getContext: () => ctx }, scene)
  water.ink.fill(0)
  water.splat({ x: 8, y: 6, ex: 8, ey: 6, radius: 3, color: [1, 0, 0] })
  const field = new Float32Array(scene.nx * scene.ny * 4)
  field[4 * (scene.nx * scene.ny - 1)] = 2
  for (const scale of [3, .5, 1.5, 2, 1]) {
    water.setScale(scale)
    const { w, h } = water
    assert.equal(w, 32 * scale)
    assert.equal(h, 24 * scale)
    assert.ok(water.ink[4 * (w * h / 2 + w / 2)] > 50)
    assert.equal(water.ink[0], 0)
    water.update(field, 1 / 60, [])
    water.draw('speed', false)
    const pixels = water.image.data
    assert.ok(water.ink.every(Number.isFinite))
    assert.notDeepEqual(pixels.slice(-4), pixels.slice(0, 4))
  }
})
