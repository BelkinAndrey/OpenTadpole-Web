export const fixedStep = 1 / 60
export const zoomLimits = { min: .35, max: 20 }
export const shaderScales = [.5, 1, 1.5, 2, 3]

export function waterSize({ nx, ny }, scale, gpu) {
  const pixelsPerCell = (gpu ? 6 : 2) * scale
  return { width: nx * pixelsPerCell, height: ny * pixelsPerCell, pixelsPerCell }
}

export function gridSize(width, height) {
  const cell = Math.max(width, height) / 144
  return { nx: Math.max(12, Math.round(width / cell)), ny: Math.max(12, Math.round(height / cell)) }
}

// One texel per cell: centred velocity (cm/s), curl (1/s), relative pressure.
export function packField(f, buffer) {
  const { nx, ny, stride: s, u, v, p, pressureStep } = f
  const data = buffer ? new Float32Array(buffer, 0, nx * ny * 4) : new Float32Array(nx * ny * 4)
  let sum = 0,
    sum2 = 0,
    count = nx * ny
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      const k = j * s + i,
        a = 4 * (j * nx + i)
      data[a] = (u[k] + u[k + 1]) * 0.5
      data[a + 1] = (v[k] + v[k + s]) * 0.5
      const pressure = (p[k] + pressureStep[k]) / fixedStep
      data[a + 3] = pressure
      sum += pressure
      sum2 += pressure * pressure
    }
  const mean = sum / Math.max(1, count)
  const scale = 2.5 * Math.sqrt(Math.max(0, sum2 / Math.max(1, count) - mean * mean)) + 1e-5
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      const a = 4 * (j * nx + i)
      const l = i > 0 ? 4 : 0,
        r = i + 1 < nx ? 4 : 0
      const t = j > 0 ? nx * 4 : 0,
        b = j + 1 < ny ? nx * 4 : 0
      data[a + 2] =
        (data[a + r + 1] - data[a - l + 1]) / ((r && l ? 2 : 1) * f.dx) -
        (data[a + b] - data[a - t]) / ((b && t ? 2 : 1) * f.dy)
      data[a + 3] = (data[a + 3] - mean) / scale
    }
  return data
}

export const modes = [
  { id: 'water', name: 'Вода', low: 'Спокойная вода', high: 'След хвоста', colors: ['#103036','#226775','#7edad0'] },
  {
    id: 'ink',
    name: 'Чернила',
    low: 'Цветные чернила',
    high: '',
    colors: ['#39e4e6', '#506aff', '#e440a0', '#ffab65'],
  },
  {
    id: 'speed',
    name: 'Скорость',
    low: '0',
    high: 'см/с',
    colors: ['#101a37', '#6848ba', '#f44a80', '#ffdb75'],
  },
  {
    id: 'curl',
    name: 'Вихри',
    low: 'Против часовой',
    high: 'По часовой',
    colors: ['#44e9dc', '#0c1932', '#ff6750'],
  },
  {
    id: 'pressure',
    name: 'Давление',
    low: 'Ниже среднего',
    high: 'Выше среднего',
    colors: ['#6087ff', '#19223b', '#ffd77e'],
  },
  {
    id: 'scent',
    name: 'Запахи',
    low: 'Пища',
    high: 'Угроза',
    colors: ['#53ef91', '#10202c', '#ff565e'],
  },
]
export const speedRange = (w, h) => Math.round(Math.min(w, h) * 0.42)

// Palettes are shared by the GPU and Canvas renderers.
export const ramps = {
  water: [[13,37,44],[17,56,64],[24,80,89],[48,120,125],[112,183,175]],
  speed: [
    [13, 21, 46],
    [67, 51, 142],
    [160, 53, 169],
    [245, 79, 107],
    [255, 217, 115],
  ],
  curl: [
    [110, 255, 194],
    [21, 165, 182],
    [12, 24, 44],
    [194, 63, 94],
    [255, 154, 90],
  ],
  pressure: [
    [143, 180, 255],
    [67, 86, 195],
    [22, 28, 51],
    [193, 109, 66],
    [255, 223, 137],
  ],
}
export function lookup(name, t) {
  const colors = ramps[name],
    k = Math.max(0, Math.min(0.99999, t)) * (colors.length - 1)
  const a = Math.floor(k),
    q = k - a
  return colors[a].map((c, i) => Math.round(c + (colors[a + 1][i] - c) * q))
}

export const pigments = [
  [0.08, 0.88, 0.95],
  [0.42, 0.26, 1],
  [1, 0.16, 0.51],
  [1, 0.54, 0.12],
  [0.15, 0.98, 0.58],
]
