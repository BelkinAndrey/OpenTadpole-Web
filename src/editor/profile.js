import { profile, profileLength, noseY, anchors } from '../neural/anatomy.js'
import { drawTadpole, outline } from '../sim/tadpole-drawing.js'
import { bodyLength, skinPoint } from '../sim/tadpole.js'

const scale = profileLength / bodyLength
const mesh = profile.map(v => v / scale)
const path = outline(profile)

export function drawProfile(ctx, zoom) {
  ctx.save()
  ctx.save()
  ctx.scale(scale, scale)
  drawTadpole(ctx, mesh, zoom * scale, false)
  ctx.restore()
  ctx.fillStyle = '#43888130'
  ctx.strokeStyle = '#548580'
  ctx.lineWidth = 1.35 / zoom
  ctx.fill(path)
  ctx.stroke(path)
  ctx.strokeStyle = '#87bdb769'
  ctx.setLineDash([3 / zoom, 4 / zoom])
  ctx.lineWidth = 1 / zoom
  for (const n of anchors) {
    if (n.id.startsWith('skin') || n.id === 'hunger' || n.id === 'fatigue') continue
    const motor = n.kind === 'motor' || n.id.startsWith('bend')
    const p = skinPoint(profile, motor ? (n.y - noseY) / profileLength : .03125, n.x < 0 ? 1 : -1)
    ctx.beginPath()
    ctx.moveTo(n.x, n.y)
    ctx.lineTo(p.x, p.y)
    ctx.stroke()
  }
  ctx.restore()
}
