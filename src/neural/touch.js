import { skinPoint } from '../sim/tadpole.js'
import { sourceRadius } from '../sim/scents.js'
import { sides, stations, profile, profileLength, noseY } from './anatomy.js'

export const fingerPixels = 10
export const skinSites = [{ id: 'skin_nose', s: 0, sign: 0 }]
for (const side of sides) {
  stations.forEach((s, i) => skinSites.push({ id: 'skin' + i + '_' + side, s, sign: side === 'left' ? 1 : -1 }))
}

// Wall impulses are applied at mesh vertices. Assign each head vertex to
// its nearest receptor once, including the spaces between adjacent sensors.
const head = []
for (let i = 0; i < profile.length; i += 2) {
  const s = (profile[i + 1] - noseY) / profileLength
  if (s > .33) continue
  const side = profile[i] < 0 ? 1 : -1
  const distance = site => Math.abs(site.s - s)
  const closest = skinSites.reduce((best, site) =>
    site.sign === side && distance(site) < distance(best) ? site : best)
  head.push({ i, id: closest.id })
}

export function touchesFinger(point, finger) {
  return finger && (point.x - finger.x) ** 2 + (point.y - finger.y) ** 2 <= (finger.radius ?? .38) ** 2
}

export function setFinger(f, finger, latch = true) {
  f.finger = finger
  if (!finger || !latch) return
  // A quick tap can start and end between two 10 ms ticks or during pause.
  f.taps ??= new Set()
  for (const { id, s, sign } of skinSites)
    if (touchesFinger(skinPoint(f.swimmer.mesh, s, sign), finger)) f.taps.add(id)
}

export function readSkin(f, inputs) {
  const { mesh, vx, vy } = f.swimmer
  for (const { id, s, sign } of skinSites) {
    const p = skinPoint(mesh, s, sign)
    const contact = f.taps?.has(id) || touchesFinger(p, f.finger) ||
      (id === 'skin_nose' && f.habitat.snoutTouch) ||
      f.scents.sources.some(q => (p.x - q.x) ** 2 + (p.y - q.y) ** 2 < (sourceRadius + .16) ** 2)
    // Reserve the top of the range for mechanical contact.
    inputs[id] = contact ? 1 : Math.min(.85, Math.hypot(f.velX(p.x,p.y)-vx, f.velY(p.x,p.y)-vy) / 6)
  }
  for (const { i, id } of head) {
    const x = mesh[i], y = mesh[i + 1]
    if (Math.min(x, f.width - x, y, f.height - y) <= 1e-6) inputs[id] = 1
  }
}
