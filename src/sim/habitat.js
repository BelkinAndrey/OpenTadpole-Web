import { sourceRadius } from './scents.js'
import { swimDefaults } from './tadpole.js'

// Distances in cm, times in simulation seconds, vital rates in percentage points/s.
export const habitatDefaults = {
  maxFood: 8, foodRate: .5, threatCount: 3, threatSpeed: 3,
  chaseRadius: 4, chaseDuration: 3, respawnTime: 15,
  hungerRate: 100 / 60, fatigueRate: 2, recoveryRate: 5,
}
export const initialVitals = { health: 100, hunger: 0, fatigue: 0 }
export const mealHealing = 5
export const limitDamage = .5

const epsilon = 1e-9
const distanceSquared = (p, x, y) => (p.x - x) ** 2 + (p.y - y) ** 2

// Only charge for the portion of a step spent at the limit. A falling
// reading stops the damage immediately, even when starting at 100.
function advanceVital(vitals, key, rate, dt) {
  const before = vitals[key]
  const next = before + rate * dt
  vitals[key] = next >= 100 - epsilon ? 100 : Math.max(0, next)
  if (rate < 0 || vitals[key] < 100) return 0
  return rate ? Math.max(0, dt - (100 - before) / rate) : dt
}

// Keep a single set of positions for collisions, scent emission and drawing.
export class Habitat {
  constructor(swimmer, scents, settings, random = Math.random) {
    this.swimmer = swimmer
    this.scents = scents
    this.sources = scents.sources
    this.vitals = { ...initialVitals }
    this.random = random
    this.meals = 0
    this.snoutTouch = false
    this.hitCooldown = 0
    this.foodProgress = 0
    this.missingTime = 0
    this.config = { ...habitatDefaults, maxFood: 0, threatCount: 0 }
    if (settings) this.configure(settings)
  }

  configure(settings) {
    const previous = this.config
    this.config = { ...previous, ...settings }
    if (this.config.maxFood !== previous.maxFood) {
      this.resize('food', this.config.maxFood)
      this.foodProgress = 0
    }
    if (this.config.threatCount !== previous.threatCount) {
      this.resize('threat', this.config.threatCount)
      this.missingTime = 0
    }
  }

  resize(type, count) {
    const points = this.sources.filter(p => p.type === type)
    for (let i = count; i < points.length; i++) this.sources.splice(this.sources.indexOf(points[i]), 1)
    for (let i = points.length; i < count; i++) {
      if (!this.spawn(type)) break
    }
  }

  spawn(type, old) {
    const { width, height } = this.swimmer
    const margin = 3 * sourceRadius
    // Bound the search even if the user packs a small tank with markers.
    for (let attempt = 0; attempt < 64; attempt++) {
      const x = margin + this.random() * (width - 2 * margin)
      const y = margin + this.random() * (height - 2 * margin)
      if (old && distanceSquared(old, x, y) < 4) continue
      if (this.swimmer.touchesBody(x, y, type === 'threat' ? 1.5 : margin)) continue
      if (this.sources.some(p => distanceSquared(p, x, y) < .8 ** 2)) continue
      const point = { type, x, y }
      if (old) this.sources[this.sources.indexOf(old)] = point
      else this.sources.push(point)
      return true
    }
    return false
  }

  clear() {
    this.scents.clear()
    this.snoutTouch = false
    this.foodProgress = 0
    this.missingTime = 0
  }

  toggle({ type, x, y, tolerance = sourceRadius }) {
    let nearest = -1, distance = tolerance ** 2
    this.sources.forEach((point, i) => {
      const d = distanceSquared(point, x, y)
      if (d <= distance) { nearest = i; distance = d }
    })
    if (nearest >= 0) {
      this.sources.splice(nearest, 1)
      return
    }
    // With automatic placement off, the manual tools have no quota.
    const limit = type === 'food' ? this.config.maxFood : this.config.threatCount
    if (limit && this.sources.filter(p => p.type === type).length >= limit)
      this.sources.splice(this.sources.findIndex(p => p.type === type), 1)
    this.sources.push({ type, x, y })
  }

  contacts() {
    for (let i = this.sources.length - 1; i >= 0; i--) {
      const { type, x, y } = this.sources[i]
      if (type === 'food') {
        if (this.swimmer.touchesSnout(x, y, sourceRadius)) {
          // Keep the contact until the next neural tick, even during a drag.
          this.snoutTouch = true
          this.meals++
          this.sources.splice(i, 1)
          this.vitals.hunger = 0
          this.vitals.health = Math.min(100, this.vitals.health + mealHealing)
        }
      } else if (this.hitCooldown <= epsilon && this.swimmer.touchesBody(x, y, sourceRadius)) {
        this.vitals.health = Math.max(0, this.vitals.health - 10)
        this.hitCooldown = 1
      }
    }
  }

  moveThreat(point, dt) {
    const { chaseRadius, chaseDuration, threatSpeed, respawnTime } = this.config
    const swimmer = this.swimmer
    // A previous chase must end in relocation before detection can rearm.
    if (!point.phase && threatSpeed > 0 && swimmer.touchesBody(point.x, point.y, chaseRadius)) {
      point.phase = 'chasing'
      point.age = 0
    }
    if (point.phase === 'chasing') {
      const dx = swimmer.x - point.x, dy = swimmer.y - point.y
      const distance = Math.hypot(dx, dy)
      const time = Math.max(0, Math.min(dt, chaseDuration - point.age))
      const fraction = distance ? Math.min(1, threatSpeed * time / distance) : 0
      point.x += dx * fraction
      point.y += dy * fraction
      point.age += dt
      if (point.age + epsilon >= chaseDuration) {
        point.phase = 'resting'
        point.age = 0
      }
    } else {
      point.age = (point.age ?? 0) + dt
      if (point.age + epsilon >= respawnTime) this.spawn('threat', point)
    }
  }

  step(dt, controls) {
    const { vitals, config } = this
    // Tail drive costs energy even against a wall. Drifting is rest.
    const effort = this.swimmer.held ? 0 : controls.effort ??
      (controls.amplitude * controls.frequency / (swimDefaults.amplitude * swimDefaults.frequency))
    const hungry = advanceVital(vitals, 'hunger', config.hungerRate, dt)
    const tired = advanceVital(vitals, 'fatigue', effort ? config.fatigueRate * effort : -config.recoveryRate, dt)
    vitals.health = Math.max(0, vitals.health - limitDamage * (hungry + tired))
    this.hitCooldown = Math.max(0, this.hitCooldown - dt)

    let threats = 0
    for (const point of this.sources) {
      if (point.type === 'threat') {
        this.moveThreat(point, dt)
        threats++
      }
    }
    this.contacts()
    const food = this.sources.length - threats
    if (food >= config.maxFood) this.foodProgress = 0
    else {
      this.foodProgress += dt * config.foodRate
      if (this.foodProgress + epsilon >= 1 && this.spawn('food'))
        this.foodProgress = food + 1 === config.maxFood ? 0 : this.foodProgress - 1
    }
    if (threats >= config.threatCount) this.missingTime = 0
    else {
      this.missingTime += dt
      if (this.missingTime + epsilon >= config.respawnTime) {
        this.resize('threat', config.threatCount)
        this.missingTime = 0
      }
    }
  }
}
