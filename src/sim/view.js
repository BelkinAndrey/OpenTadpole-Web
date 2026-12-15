import { clamp } from './fluid.js'
import { zoomLimits } from './fields.js'
import { sourceRadius } from './scents.js'
import { fingerPixels } from '../neural/touch.js'
import { drawTadpole } from './tadpole-drawing.js'
import { GLWater } from './water-gl.js'
import { CanvasWater } from './water-canvas.js'

export class TankView {
  constructor(canvas, host, scene) {
    this.canvas = canvas; this.host = host; this.fluid = scene
    this.ctx = canvas.getContext('2d')
    this.zoom = 1; this.panX = 0; this.panY = 0; this.hover = null
    this.dirty = true; this.frame = null
    this.trail = []; this.lastTrail = -1
    this.motes = Array.from({length:440},(_,i)=>({x:((i*.618033+.21)%1)*scene.width,y:((i*.754878+.52)%1)*scene.height}))
    this.openWater(true)
  }
  openWater(tryGPU) {
    // Reuse the GPU context across ordinary resets and size changes.
    let canvas = this.host.firstElementChild || document.createElement('canvas')
    if (tryGPU) {
      const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, failIfMajorPerformanceCaveat: true })
      if (gl && !gl.isContextLost()) {
        try {
          this.water = new GLWater(canvas, gl, this.fluid)
          this.renderer = 'WebGL 2'
        } catch (err) {
          console.warn('WebGL renderer unavailable', err)
        }
      }
    }
    if (!this.water) {
      canvas = document.createElement('canvas')
      this.water = new CanvasWater(canvas, this.fluid); this.renderer = 'Canvas 2D'
    }
    this.host.replaceChildren(canvas)
    this.onLost = e => {
      e.preventDefault()
      this.water = null; this.openWater(false)
      if (this.frame) this.water.update(this.frame, 0, [])
      this.dirty = true
    }
    canvas.addEventListener('webglcontextlost', this.onLost)
  }
  dispose() {
    this.water.canvas.removeEventListener('webglcontextlost',this.onLost)
    this.water.dispose()
  }
  update(frame,dt,strokes) {
    this.frame=frame; this.water.update(frame,dt,strokes); this.dirty=true
    const f=this.fluid
    for(const p of this.motes){
      const k=4*(Math.min(f.ny-1,Math.floor(p.y/f.height*f.ny))*f.nx+Math.min(f.nx-1,Math.floor(p.x/f.width*f.nx)))
      p.x=clamp(p.x+dt*frame[k],0,f.width);p.y=clamp(p.y+dt*frame[k+1],0,f.height)
    }
  }
  resize() {
    const previousScale = this.w && this.h ? this.scale : null
    this.w = this.canvas.clientWidth; this.h = this.canvas.clientHeight
    // Keep the same world point at the centre when the inspector opens or closes.
    if (previousScale) {
      const ratio = this.scale / previousScale
      this.panX *= ratio; this.panY *= ratio
    }
    this.dpr = Math.min(window.devicePixelRatio || 1, 2)
    this.canvas.width = Math.max(1, Math.round(this.w * this.dpr))
    this.canvas.height = Math.max(1, Math.round(this.h * this.dpr))
  }
  get scale() {
    const margin = this.w < 550 ? 17 : 30
    const labels = this.h < 180 ? 16 : 50
    return Math.max(.05, Math.min((this.w - 2 * margin) / this.fluid.width,
      (this.h - labels) / this.fluid.height)) * this.zoom
  }
  get left() { return (this.w - this.fluid.width * this.scale) * .5 + this.panX }
  get top() { return (this.h - this.fluid.height * this.scale) * .5 + this.panY }
  world(x, y) { return { x: (x - this.left) / this.scale, y: (y - this.top) / this.scale } }
  zoomAt(factor, x = this.w / 2, y = this.h / 2) {
    const before = this.world(x, y)
    this.zoom = clamp(this.zoom * factor, zoomLimits.min, zoomLimits.max)
    this.panX += x - (before.x * this.scale + this.left)
    this.panY += y - (before.y * this.scale + this.top)
  }
  fit() { this.zoom = 1; this.panX = 0; this.panY = 0 }
  draw(grid, lines, mode, showMesh, showTrail, shaderScale) {
    const ctx = this.ctx, f = this.fluid, s = this.scale
    if (!this.frame) return
    if (this.water.scale !== shaderScale) {
      this.water.setScale(shaderScale)
      this.dirty = true
    }
    if (this.dirty || this.lastMode !== mode || this.lastLines !== lines) {
      this.water.draw(mode, lines)
      this.dirty = false; this.lastMode = mode; this.lastLines = lines
    }
    const x = this.left, y = this.top, w = f.width*s, h = f.height*s
    const placement = [x,y,w,h].join(',')
    if (placement !== this.placement) {
      this.host.style.width = w+'px'; this.host.style.height = h+'px'
      this.host.style.transform = 'translate('+x+'px,'+y+'px)'
      this.placement = placement
    }
    ctx.setTransform(this.dpr,0,0,this.dpr,0,0); ctx.clearRect(0,0,this.w,this.h)
    ctx.save(); ctx.beginPath(); ctx.rect(x,y,w,h); ctx.clip()
    ctx.translate(x,y); ctx.scale(s,s)
    if (grid) {
      ctx.beginPath()
      for (let a = 0; a <= f.width; a += 2) { ctx.moveTo(a, 0); ctx.lineTo(a, f.height) }
      for (let b = 0; b <= f.height; b += 2) { ctx.moveTo(0, b); ctx.lineTo(f.width, b) }
      ctx.strokeStyle = '#6ab3ac1a'; ctx.lineWidth = .65 / s; ctx.stroke()
    }
    if(mode==='water'){
      ctx.fillStyle='#c2dfd75c'
      for(const p of this.motes) ctx.fillRect(p.x,p.y,.85/s,.85/s)
    }
    if(f.mesh){
      if(f.elapsed-this.lastTrail>.09){
        this.trail.push({x:f.x,y:f.y})
        if(this.trail.length>120) this.trail.shift()
        this.lastTrail=f.elapsed
      }
      if(showTrail&&this.trail.length){
        ctx.beginPath();ctx.moveTo(this.trail[0].x,this.trail[0].y)
        for(const p of this.trail) ctx.lineTo(p.x,p.y)
        ctx.setLineDash([2/s,4/s]);ctx.lineWidth=1/s;ctx.strokeStyle='#dfc18d80';ctx.stroke();ctx.setLineDash([])
      }
      drawTadpole(ctx,f.mesh,s,showMesh,f.look)
    }
    // Keep markers legible over both the body and the concentration field.
    for (const point of f.sources) {
      const radius = Math.max(sourceRadius, 3.5 / s)
      if (point.phase === 'chasing') {
        ctx.beginPath()
        ctx.arc(point.x, point.y, radius + (4 + 1.5 * Math.sin(8 * f.elapsed)) / s, 0, Math.PI * 2)
        ctx.strokeStyle = '#ff6574'; ctx.lineWidth = 1.5 / s; ctx.stroke()
      }
      ctx.beginPath()
      ctx.arc(point.x, point.y, radius, 0, Math.PI * 2)
      ctx.strokeStyle = '#081318bf'; ctx.lineWidth = 3 / s; ctx.stroke()
      ctx.fillStyle = point.type === 'food' ? '#54f58b' : '#ff4857'; ctx.fill()
      ctx.strokeStyle = point.type === 'food' ? '#c1ffd5' : '#ffb8bb'
      ctx.lineWidth = .9 / s; ctx.stroke()
    }
    if (this.hover) {
      const { x: hx, y: hy, radius } = this.hover
      ctx.beginPath(); ctx.arc(hx, hy, radius, 0, 2 * Math.PI)
      ctx.fillStyle = '#58e1ca09'; ctx.fill()
      ctx.lineWidth = 1 / s; ctx.setLineDash([3 / s, 4 / s]); ctx.strokeStyle = '#93e9d8a6'; ctx.stroke(); ctx.setLineDash([])
    }
    ctx.restore()
    ctx.strokeStyle = '#478a8c'; ctx.lineWidth = 1; ctx.strokeRect(x, y, w, h)
    for (const [cx, cy, dx, dy] of [[x,y,1,1],[x+w,y,-1,1],[x,y+h,1,-1],[x+w,y+h,-1,-1]]) {
      ctx.beginPath(); ctx.moveTo(cx + dx * 10, cy); ctx.lineTo(cx, cy); ctx.lineTo(cx, cy + dy * 10)
      ctx.strokeStyle = '#7ce5cf'; ctx.lineWidth = 2; ctx.stroke()
    }
    // The cursor keeps its screen size, including over the tank margins.
    if (this.finger) {
      ctx.beginPath()
      ctx.arc(x + this.finger.x * s, y + this.finger.y * s, fingerPixels, 0, Math.PI * 2)
      ctx.fillStyle = '#ffd58b30'; ctx.fill()
      ctx.strokeStyle = '#171913ad'; ctx.lineWidth = 3; ctx.stroke()
      ctx.strokeStyle = '#ffdb99'; ctx.lineWidth = 1.5; ctx.stroke()
    }
  }

}
