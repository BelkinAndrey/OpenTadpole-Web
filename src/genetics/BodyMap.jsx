import { t, displayName } from '../i18n.js'
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Crosshair, Focus, Maximize, Minus, Plus, Tags } from 'lucide-react'
import { profile, noseY, profileLength, fixed } from '../neural/anatomy.js'
import { outline } from '../sim/tadpole-drawing.js'
import { skinPoint } from '../sim/tadpole.js'
import { clamp, gradients, unit, round, targetType, vector } from './genome.js'

const contour = outline(profile)
const modes = { both: 'Оба градиента', along: 'Нос → хвост', across: 'Лево → право', off: 'Без градиента' }
const tint = { neuron: '#7ee5d1', ganglion: '#c4a0ff', motor: '#ffbe76', sensor: '#94c9f3', inter: '#9aebbd' }
const colour = n => n.members ? tint.ganglion : n.id.startsWith('food') ? '#90e69e' :
  n.id.startsWith('threat') ? '#ff8b95' : n.id.startsWith('bend') ? '#bcb0fa' : tint[n.kind]
const head = { x: 0, y: noseY + .17 * profileLength, span: .4 }
const full = { x: 0, y: 0, span: 1.14 }
const percent = n => Number(n.toFixed(2)) + '%'

// Each row has its own transverse gradient. In particular, both extremes
// remain reachable on the narrow tail, matching the coordinates of the genes.
function gradientMap(mode) {
  const img = document.createElement('canvas')
  const h = img.height = 3200, w = img.width = 680
  const ctx = img.getContext('2d')
  for (let j = 0; j < h; j++) {
    const s = (j + .5) / h
    const l = w/2 + skinPoint(profile,s,1).x * h/profileLength
    const r = w/2 + skinPoint(profile,s,-1).x * h/profileLength
    const row = ctx.createLinearGradient(l,0,r,0)
    row.addColorStop(0, '#a476ff')
    row.addColorStop(.5, '#354b78')
    row.addColorStop(1, '#ff9972')
    ctx.fillStyle = row
    if (mode === 'both' || mode === 'across') ctx.fillRect(0,j,w,1)
  }
  if (mode === 'both' || mode === 'along') {
    const column = ctx.createLinearGradient(0,0,0,h)
    column.addColorStop(0, '#32edca')
    column.addColorStop(.45, '#2878cb')
    column.addColorStop(1, '#fe69ad')
    ctx.globalAlpha = mode === 'both' ? .47 : 1
    ctx.fillStyle = column
    ctx.fillRect(0,0,w,h)
  }
  return img
}
function circle(c, p, r, fill, stroke, width = 1.5) {
  c.beginPath()
  c.arc(p.x,p.y,r,0,Math.PI*2)
  if (fill) { c.fillStyle = fill; c.fill() }
  if (stroke) { c.lineWidth = width; c.strokeStyle = stroke; c.stroke() }
}
function arrow(c,a,b,color,width,dashed,offset) {
  c.beginPath()
  const angle = Math.atan2(b.y-a.y,b.x-a.x)
  const d = Math.hypot(b.x-a.x,b.y-a.y)
  c.strokeStyle = color
  c.lineWidth = width
  if (d < 1) {
    c.arc(a.x,a.y-11,11,0,Math.PI*2)
    c.stroke()
    return
  }
  c.save()
  c.translate(a.x,a.y); c.rotate(angle)
  c.moveTo(0,0); c.lineTo(d,0)
  if (dashed) c.setLineDash([5,4])
  c.stroke()
  if (d > offset + 10) {
    c.beginPath(); c.moveTo(d-offset,0); c.lineTo(d-offset-7,3.5); c.lineTo(d-offset-7,-3.5)
    c.fillStyle = color; c.fill()
  }
  c.restore()
}
const mini = (w,h) => w > 450 && h > 350 ? { x: 18, y: h-189, w: 62, h: 170 } : null
function draw({ canvas, result, mode, camera, selected, active, labels, gradient, compiled, hover, geneIndex, marker }) {
  const { w,h,scale, screen, world } = camera
  const c = canvas.getContext('2d')
  const ratio = Math.min(2,window.devicePixelRatio || 1)
  if (canvas.width !== Math.round(w*ratio) || canvas.height !== Math.round(h*ratio)) {
    canvas.width = Math.round(w*ratio)
    canvas.height = Math.round(h*ratio)
  }
  c.setTransform(ratio,0,0,ratio,0,0)
  c.clearRect(0,0,w,h)
  const origin = screen({x:0,y:0})
  const step = 1000 * 2 ** Math.ceil(Math.log2(24 / (1000*scale))) * scale
  c.fillStyle = '#283647'
  for (let i=origin.x%step;i<w;i+=step) for (let j=origin.y%step;j<h;j+=step) c.fillRect(i,j,1.3,1.3)
  function body(start,s) {
    c.save()
    c.translate(start.x,start.y); c.scale(s,s)
    c.fillStyle = '#172d38'; c.fill(contour)
    c.save()
    c.clip(contour)
    c.globalAlpha = .78
    const width = profileLength * gradient.width / gradient.height
    c.drawImage(gradient,-width/2,noseY,width,profileLength)
    c.restore()
    c.strokeStyle = '#94d8d6a8'; c.lineWidth = 1.3/s; c.stroke(contour)
    c.restore()
  }
  body(origin,scale)
  c.strokeStyle = '#c9f8ff3b'; c.lineWidth = 1; c.setLineDash([4,5])
  c.beginPath(); c.moveTo(origin.x,origin.y+noseY*scale); c.lineTo(origin.x,origin.y-noseY*scale); c.stroke()
  c.setLineDash([])
  c.font = '10px "IBM Plex Mono", monospace'
  c.fillStyle = '#8095a6'; c.textAlign = 'right'
  for (let i=0;i<=100;i+=5) {
    const y = screen({x:0,y:noseY+i*unit}).y
    if (y<20 || y>h-34 || (i%10 && scale*unit<6)) continue
    c.fillText(i+'%',w-14,y+3)
    c.fillRect(w-9,y,7,1)
  }

  const chosen = result.projections.find(p=>p.gene === selected && p.index === active)
  const painted = compiled ? result.net.synapses : result.projections
  const stride = Math.max(1,Math.ceil(painted.length/15000))
  for (let i=0; i<painted.length; i+=stride) {
    const edge = painted[i]
    const source = compiled ? result.points.get(edge.source) : edge.source
    const target = compiled ? result.points.get(edge.target) : edge.end
    const relevant = selected && (result.owners.get(source.id) === selected || result.owners.get(target.id) === selected)
    const sourceKind = compiled ? edge.kind : edge.axon.kind
    const color = !compiled && !edge.contacts.length ? '#ff9b72' : sourceKind !== 'direct' ? '#d2abff' :
      edge.weight < 0 ? '#ff8a99' : '#9df2d4'
    c.globalAlpha = relevant ? .88 : painted.length > 80 ? .16 : .38
    arrow(c,screen(source),screen(target),color,relevant ? 1.5 : 1,!compiled || sourceKind !== 'direct',8)
  }
  c.globalAlpha = 1
  if (chosen) {
    const end = screen(chosen.end)
    const ink = chosen.contacts.length ? '#ffda86' : '#ff9878'
    c.setLineDash([3,3])
    circle(c,end,chosen.axon.tolerance*unit*scale,ink+'12',ink+'bb',1)
    c.setLineDash([])
    arrow(c,screen(chosen.source),end,ink,2,false,12)
    for (const dest of chosen.contacts) circle(c,screen(dest),12,null,ink)
    if (!compiled) {
      circle(c,end,5,'#182633',ink)
      c.strokeStyle = ink
      c.beginPath(); c.moveTo(end.x-11,end.y); c.lineTo(end.x+11,end.y)
      c.moveTo(end.x,end.y-11); c.lineTo(end.x,end.y+11); c.stroke()
    }
  }
  const visible = p => p.x > -100 && p.x < w+100 && p.y > -30 && p.y < h+30
  for (const g of result.net.ganglia) {
    const p = screen(g)
    c.setLineDash([5,4])
    circle(c,p,g.radius*scale,'#c697ff20','#d2afff')
    c.setLineDash([])
  }
  const compact = scale*unit < 8
  const text = (s,p,align,color) => {
    c.textAlign = align; c.font = '500 11px "Inter Variable", sans-serif'
    c.strokeStyle = '#0a121bf0'; c.lineWidth = 4; c.lineJoin = 'round'; c.strokeText(s,p.x,p.y)
    c.fillStyle = color; c.fillText(s,p.x,p.y)
  }
  for (const n of result.net.neurons) {
    const p = screen(n)
    if (!visible(p)) continue
    const base = fixed.has(n.id)
    const owner = result.owners.get(n.id)
    if (!base && !compiled) continue
    const color = n.polarity === 'inh' ? '#ff90a0' : colour(n)
    const r = compact ? 3.3 : base ? 5 : 4
    if (owner && owner === selected || n.id === hover) circle(c,p,r+4,'#fffae211','#fffad2')
    circle(c,p,r,base ? '#101b26' : color,color,1.4)
    if (base) circle(c,p,r*.4,color)
    if (base && (n.id === hover || (labels && (!compact || n.kind === 'motor' || n.id.startsWith('skin'))))) {
      const dir = n.x < 0 ? -1 : 1
      text(displayName(n.label),{x:p.x+dir*(r+6),y:p.y+4},dir<0?'right':'left','#d4e5ee')
    }
  }
  for (const [key,n] of result.sources) {
    const p = screen(n)
    if (!visible(p)) continue
    const on = key === selected
    const color = n.members ? tint.ganglion : n.polarity === 'inh' ? '#ff90a0' : colour(n)
    const r = compact ? 6 : 10
    if (fixed.has(n.id)) continue
    if (on || n.id === hover) circle(c,p,r+6,'#ffe2a12b','#ffda86')
    if (n.members) {
      c.save(); c.translate(p.x,p.y); c.rotate(Math.PI/4)
      c.fillStyle = '#2c1f42'; c.strokeStyle = color; c.lineWidth = 1.7
      c.fillRect(-r*.76,-r*.76,r*1.52,r*1.52); c.strokeRect(-r*.76,-r*.76,r*1.52,r*1.52)
      c.restore()
    } else circle(c,p,r,'#102b30',color,1.8)
    if (!compact) {
      c.fillStyle = color; c.font = 'bold 10px sans-serif'; c.textAlign = 'center'
      c.fillText(String(geneIndex.get(key)),p.x,p.y+3.5)
    }
    if (on || n.id === hover || labels && !compact && result.sources.size <= 14)
      text(displayName(n.label),{x:p.x,y:p.y-r-9},'center','#fff7de')
  }
  if (marker) {
    circle(c,marker,8,'#19263799','#fff2bc')
    if (chosen && mode === 'aim') arrow(c,screen(chosen.source),marker,'#fff2bc',1,true,9)
  }
  const map = mini(w,h)
  if (map) {
    c.fillStyle = '#0d1924f2'; c.strokeStyle = '#344352'; c.lineWidth = 1
    c.beginPath(); c.roundRect(map.x,map.y,map.w,map.h,9); c.fill(); c.stroke()
    const mid = {x:map.x+map.w/2,y:map.y+map.h/2}, s = (map.h-20)/profileLength
    body(mid,s)
    for (const n of result.sources.values()) circle(c,{x:mid.x+s*n.x,y:mid.y+s*n.y},1.7,'#fff3b5')
    const left = mid.x+s*world({x:0,y:0}).x, top = mid.y+s*world({x:0,y:0}).y
    c.save(); c.clip()
    c.lineWidth = 1; c.strokeStyle = '#8ae2cb'; c.fillStyle = '#70ffcf16'
    const box = [Math.max(map.x+4,left),top,Math.min(map.x+map.w-4,left+s*w/scale)-Math.max(map.x+4,left),s*h/scale]
    c.fillRect(...box); c.strokeRect(...box); c.restore()
  }
}

export default function BodyMap({ genome, result, compiled, setCompiled, selected, active, mode, setMode, select, place, aim, move }) {
  const canvas = useRef(), drag = useRef()
  const [size, resize] = useState({w:1,h:1})
  const [view, setView] = useState(head)
  const [overlay,setOverlay] = useState('both')
  const [labels,setLabels] = useState(true)
  const [hover,setHover] = useState(null)
  const [pointer,setPointer] = useState(null)
  const gradient = useMemo(()=>gradientMap(overlay),[overlay])
  const geneIndex = useMemo(()=>new Map(genome.genes.map((g,i)=>[g.id,i+1])),[genome])
  const { w,h } = size
  const scale = Math.min(h,w*1.6)/(view.span*profileLength)
  const screen = p => ({ x: w/2+(p.x-view.x)*scale, y: h/2+(p.y-view.y)*scale })
  const world = p => ({ x: view.x+(p.x-w/2)/scale, y: view.y+(p.y-h/2)/scale })
  const camera = { w,h,scale,screen,world }
  const point = e => {
    const rect = canvas.current.getBoundingClientRect()
    return { x:e.clientX-rect.left, y:e.clientY-rect.top }
  }
  const zoom = (factor,p={x:w/2,y:h/2}) => {
    const span = clamp(view.span/factor,.008,1.7)
    const pivot = world(p)
    setView({span,x:pivot.x+(view.x-pivot.x)*span/view.span,y:pivot.y+(view.y-pivot.y)*span/view.span})
  }
  const hit = p => {
    let best = 13, match
    for (const n of result.points.values()) {
      if (!compiled && !fixed.has(n.id) && n !== result.sources.get(result.owners.get(n.id))) continue
      const xy = screen(n), d = Math.hypot(p.x-xy.x,p.y-xy.y)
      if (d<=best) { best=d; match=n }
    }
    return match
  }
  const coords = p => {
    const { along, across } = gradients(world(p))
    return { along: round(along), across: round(across) }
  }
  useLayoutEffect(()=>{
    const observer = new ResizeObserver(([e])=>resize({w:e.contentRect.width,h:e.contentRect.height}))
    observer.observe(canvas.current)
    return ()=>observer.disconnect()
  },[])
  useEffect(()=>{
    const wheel = e => { e.preventDefault(); zoom(Math.exp(-e.deltaY*.0017),point(e)) }
    const el = canvas.current
    el.addEventListener('wheel',wheel,{passive:false})
    return ()=>el.removeEventListener('wheel',wheel)
  })
  useLayoutEffect(()=>{
    if (!result || w<2 || h<2) return
    draw({ canvas:canvas.current, result, mode, camera, selected, active, labels, gradient, compiled, hover, geneIndex,
      marker:mode && pointer })
  })
  const current = result?.sources.get(selected)
  const onDown = e => {
    if (!result) return
    const p = point(e), n = hit(p), map = mini(w,h)
    if (map && p.x>=map.x && p.x<=map.x+map.w && p.y>=map.y && p.y<=map.y+map.h) {
      setView({...view,x:0,y:clamp((p.y-map.y-10)/(map.h-20)-.5,-.5,.5)*profileLength})
      return
    }
    if (!e.button && mode === 'aim' && current) {
      const to = n || world(p)
      const bearing = vector(current,to)
      aim({ ...bearing, distance:Math.min(bearing.distance,150), ...(n ? { target: n === current ? 'self' : targetType(n) } : {}) })
      setMode('')
      return
    }
    if (!e.button && ['neuron','ganglion'].includes(mode)) {
      place(mode,coords(p));setMode('')
      return
    }
    canvas.current.setPointerCapture(e.pointerId)
    if (!e.button && n) {
      const key = result.owners.get(n.id)
      select(key,n)
      if (key && !fixed.has(n.id) && !compiled) drag.current={gene:key,p}
    } else drag.current = {p,view}
  }
  const onMove = e => {
    if (!result) return
    const p = point(e)
    setPointer(p)
    const d = drag.current
    if (!d) return setHover(hit(p)?.id)
    const dx=p.x-d.p.x,dy=p.y-d.p.y
    if (d.gene) {
      if (Math.hypot(dx,dy)>2) { move(d.gene,coords(p),!!d.moved); d.moved=true }
    } else setView({...view,x:d.view.x-dx/scale,y:d.view.y-dy/scale})
  }
  const display = pointer ? coords(pointer) : current && gradients(current)
  return <section className="gene-map panel">
    <div className="map-tools">
      <div className="segment">
        <button aria-pressed={!compiled} onClick={()=>setCompiled(false)}>{t('Схема')}</button>
        <button aria-pressed={compiled} onClick={()=>setCompiled(true)}>{t('Синтез')}</button>
      </div>
      <select aria-label={t('Градиенты')} value={overlay} onChange={e=>setOverlay(e.target.value)}>
        {Object.entries(modes).map(([v,s])=><option key={v} value={v}>{t(s)}</option>)}
      </select>
      <button title={t('Подписи')} aria-label={t('Подписи')} aria-pressed={labels} onClick={()=>setLabels(!labels)}><Tags size={16}/></button>
    </div>
    <div className={'body-stage'+(mode?' placing':'')}>
      <canvas ref={canvas} aria-label={t('Карта генов на профиле головастика')} onPointerDown={onDown} onPointerMove={onMove}
        onContextMenu={e=>e.preventDefault()} onPointerLeave={()=>{setPointer(null);setHover(null)}}
        onLostPointerCapture={()=>drag.current=null} />
      <div className="gradient-key">
        {['along','both'].includes(overlay) && <div>{t('Нос')}<i/>{t('Хвост')}</div>}
        {['across','both'].includes(overlay) && <div>{t('Лево')}<i className="lateral"/>{t('Право')}</div>}
      </div>
      <div className="map-zoom">
        <button title={t('К выбранному гену')} aria-label={t('К выбранному гену')} disabled={!current} onClick={()=>setView({x:current.x,y:current.y,span:.16})}><Crosshair size={15}/></button>
        <button title={t('Голова')} aria-label={t('Голова')} onClick={()=>setView(head)}><Focus size={15}/></button>
        <button title={t('Вписать всё тело')} aria-label={t('Вписать всё тело')} onClick={()=>setView(full)}><Maximize size={15}/></button>
        <button title={t('Уменьшить')} aria-label={t('Уменьшить')} onClick={()=>zoom(.75)}><Minus size={15}/></button>
        <button title={t('Увеличить')} aria-label={t('Увеличить')} onClick={()=>zoom(1.33)}><Plus size={15}/></button>
      </div>
      {mode && <button className="place-message" onClick={()=>setMode('')}>{mode==='aim'?t('Укажите цель'):mode==='neuron'?t('Поставьте нейрон'):t('Поставьте ганглий')} {t('· Отмена ×')}</button>}
    </div>
    <div className="map-footer"><span>{display ? '↕ '+percent(display.along)+'　↔ '+percent(display.across) : t('49 базовых нейронов')}</span>
      <span>{compiled ? (result.net.synapses.length>15000?t('Показана часть синапсов'):t('Синапсы сети')) : t('Пунктир — направление роста')}</span></div>
  </section>
}
