// Initial pigments follow warped ribbons. After seeding, only fluid transport
// and actual brush strokes change the dye texture.
import { lookup, pigments } from './fields.js'

export function seedPigment(w, h, aspect) {
  const bytes = new Uint8Array(w * h * 4)
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      let x = (i + 0.5) / w,
        y = (j + 0.5) / h
      for (const [cx, cy, twist, r] of [
        [0.28, 0.45, 6.2, 0.23],
        [0.69, 0.55, -6.8, 0.22],
      ]) {
        const ax = (x - cx) * aspect,
          ay = y - cy,
          a = twist * Math.exp(-(ax * ax + ay * ay) / (2 * r * r))
        x = cx + (ax * Math.cos(a) - ay * Math.sin(a)) / aspect
        y = cy + ax * Math.sin(a) + ay * Math.cos(a)
      }
      const a = 4 * (i + j * w)
      for (let n = 0; n < 3; n++) {
        const d =
          y - (0.24 + 0.245 * n + 0.12 * Math.sin(7 * x + n * 0.9) + 0.038 * Math.sin(22 * x + 8 * y + n))
        const folds = 0.5 + 0.5 * Math.cos(132 * d + 2.7 * Math.sin(17 * x + 31 * y + n))
        const filaments = 0.5 + 0.5 * Math.sin(470 * d + 4 * Math.sin(33 * x + 29 * y))
        const density = Math.exp((-d * d) / 0.008) * (0.16 + 0.75 * folds * folds + 0.19 * filaments ** 3)
        const tone = pigments[[0, 2, 1][n]],
          warm = n === 1 ? 0.75 * (0.5 + 0.5 * Math.sin(9 * x + 12 * y)) ** 2 : 0
        for (let c = 0; c < 3; c++)
          bytes[a + c] = Math.min(
            255,
            bytes[a + c] + 255 * density * (tone[c] * (1 - warm) + pigments[3][c] * warm),
          )
      }
      bytes[a + 3] = 255
    }
  return bytes
}

export function rampPixels(name) {
  const bytes = new Uint8Array(256 * 4)
  for (let i = 0; i < 256; i++) bytes.set([...lookup(name, i / 255), 255], i * 4)
  return bytes
}
