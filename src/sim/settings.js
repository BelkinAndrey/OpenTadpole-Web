import { modes, shaderScales } from './fields.js'
import { maxDiffusion } from './scents.js'
import { habitatDefaults } from './habitat.js'

// Only these parameters change when applying the survival preset to a saved tank.
export const survivalSettings = {
  hungerRate: 1.5, fatigueRate: .4, recoveryRate: 2,
  threatCount: 4, threatSpeed: 3.5, respawnTime: 20,
}

// Initial scene settings are independent of the reference stroke used to calculate effort.
export const defaults = {
  ...habitatDefaults,
  width: 200, height: 100, viscosity: .02, strength: 100, radius: 9.2, tempo: 1,
  manual: false, amplitude: 80, frequency: 2.9, balance: -10,
  ...survivalSettings,
  display: 'scent', shaderScale: 3, diffusion: 10, scentStrength: 300, receptorContrast: 10,
  grid: false, lines: true, mesh: false, trail: false, panelHidden: false,
}
export const settingsKey = 'opentadpole.scene.v1'
export const tempos = [.5, 1, 2, 5, 10]
export const dimensionLimits = { min: 15, max: 300, step: 1 }
export const limits = {
  width: dimensionLimits, height: dimensionLimits,
  amplitude: { min: 0, max: 80, step: 1 },
  frequency: { min: 0, max: 5, step: .1 },
  balance: { min: -100, max: 100, step: 1 },
  hungerRate: { min: 0, max: 10, step: 1 / 60 },
  fatigueRate: { min: 0, max: 10, step: .1 },
  recoveryRate: { min: 0, max: 20, step: .1 },
  maxFood: { min: 0, max: 50, step: 1 },
  foodRate: { min: 0, max: 3, step: .1 },
  threatCount: { min: 0, max: 20, step: 1 },
  threatSpeed: { min: 0, max: 12, step: .5 },
  chaseRadius: { min: .5, max: 15, step: .5 },
  chaseDuration: { min: .5, max: 10, step: .5 },
  respawnTime: { min: 1, max: 60, step: 1 },
  viscosity: { min: 0, max: 1, step: .01 },
  diffusion: { min: 0, max: maxDiffusion, step: .05 },
  scentStrength: { min: 0, max: 300, step: 5 },
  receptorContrast: { min: 1, max: 10, step: .5 },
  strength: { min: 0, max: 100, step: 1 },
  radius: { min: .3, max: 12, step: .1 },
  tempo: { min: .5, max: 10, step: .5 },
}

export function readSettings(saved) {
  const settings = { ...defaults }
  try {
    if (saved === undefined) saved = JSON.parse(localStorage.getItem(settingsKey))
    if (!saved || typeof saved !== 'object') return settings
    for (const [key, { min, max, step }] of Object.entries(limits)) {
      const value = saved[key]
      if (Number.isFinite(value) && value >= min && value <= max) {
        settings[key] = Math.round(value / step) / (1 / step)
      }
    }
    for (const key of ['manual', 'grid', 'lines', 'mesh', 'trail', 'panelHidden']) {
      if (typeof saved[key] === 'boolean') settings[key] = saved[key]
    }
    if (shaderScales.includes(saved.shaderScale)) settings.shaderScale = saved.shaderScale
    if (modes.some(mode => mode.id === saved.display)) settings.display = saved.display
  } catch {
    // Missing storage access or invalid JSON uses the initial scene.
  }
  return settings
}
