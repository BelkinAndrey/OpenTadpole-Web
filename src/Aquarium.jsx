import { t } from './i18n.js'
import React, { useEffect, useImperativeHandle, useRef } from 'react'
import { clamp } from './sim/fluid.js'
import { hitStation } from './sim/tadpole.js'
import { sourceRadius } from './sim/scents.js'
import { fingerPixels } from './neural/touch.js'
import { observe } from './client.js'
import { gridSize, pigments } from './sim/fields.js'
import { TankView } from './sim/view.js'

export default function Aquarium({ api, width, height, revision, options, report, onControl, onError, onZoom }) {
  const element = useRef(null), waterHost = useRef(null), engine = useRef(null), latest = useRef(options)
  latest.current = options
  useImperativeHandle(api, () => ({
    zoom(factor) {
      const v = engine.current?.view
      if (v) { v.zoomAt(factor); onZoom(v.zoom) }
    },
    fit() {
      const v = engine.current?.view
      if (v) { v.fit(); onZoom(v.zoom) }
    },
    clearSources() { engine.current?.clearSources() },
  }), [onZoom])

  useEffect(() => {
    const canvas = element.current
    const f = { width, height, ...gridSize(width,height), mesh: null, x: 0, y: 0, speed: 0, elapsed: 0, sources: [] }
    const v = new TankView(canvas, waterHost.current, f)
    let pending = null, busy = false, disposed = false, stamp, nextPoll = 0
    let edits = [], impulses = [], marks = [], sentMarks = [], colorIndex = 0
    async function poll() {
      busy = true
      const request = { edits, impulses, after: stamp }
      edits = []; impulses = []; sentMarks = marks; marks = []
      try {
        const frame = await observe('frame', request)
        if (disposed) return
        onControl(frame)
        onError('')
        f.look = frame.look
        if (!frame.buffer || frame.settings.width !== width || frame.settings.height !== height) return
        stamp = frame.stamp
        frame.field = new Float32Array(frame.buffer, frame.offset, f.nx * f.ny * 4)
        const start = frame.offset + frame.field.byteLength
        frame.scent = start < frame.buffer.byteLength ? new Float32Array(frame.buffer, start) : null
        pending = frame
      } catch (e) {
        if (!disposed) onError(e.message)
        nextPoll = performance.now() + 1500
      } finally {
        busy = false
      }
    }
    engine.current = { view: v, clearSources: () => edits.push({ kind: 'clearSources' }) }
    v.resize(); onZoom(1)
    const observer = new ResizeObserver(() => v.resize())
    observer.observe(canvas)
    let id, frames = 0, fps = 0, lastFps = 0, lastReport = 0, nextTouch = 0
    let cursor = null
    function syncFinger(now, force = false) {
      if (!cursor) return
      const { x, y } = v.world(cursor.x, cursor.y)
      const radius = fingerPixels / v.scale
      if (!force && now < nextTouch && v.finger?.x === x && v.finger.y === y && v.finger.radius === radius) return
      v.finger = { x, y, radius }
      const outside = x < -radius || y < -radius || x > width + radius || y > height + radius
      edits.push(outside ? { kind: 'fingerUp' } : { kind: 'finger', ...v.finger, hover: cursor.hover })
      nextTouch = now + 200
    }
    function finger(p, hover = false) {
      if (p && (p.x < 0 || p.y < 0 || p.x >= v.w || p.y >= v.h)) p = null
      if (!p && !cursor) return
      cursor = p && { ...p, hover }
      canvas.classList.toggle('finger-active', Boolean(cursor))
      if (cursor) syncFinger(performance.now(), true)
      else {
        v.finger = null
        edits.push({ kind: 'fingerUp' })
      }
    }
    const emit = () => report({ elapsed: f.elapsed, fps, nx: f.nx, ny: f.ny, speed: f.speed, renderer: v.renderer,
      receptors: f.receptors, vitals: f.vitals, levels: f.levels, tick: f.tick,
      food: f.sources.filter(p => p.type === 'food').length, threats: f.sources.filter(p => p.type === 'threat').length })
    emit()
    function tick(now) {
      const o = latest.current
      let refresh = false
      if (pending) {
        const frame = pending
        pending = null
        f.levels = frame.levels; f.tick = frame.tick
        refresh = o.paused || Boolean(frame.scent) !== Boolean(f.scent)
        f.receptors = frame.receptors
        f.vitals = frame.vitals
        f.scent = frame.scent
        f.sources = frame.sources
        v.update(frame.field, frame.elapsed-f.elapsed, sentMarks)
        f.elapsed = frame.elapsed
        f.mesh=frame.vertices; f.x=frame.x; f.y=frame.y; f.speed=frame.speed
        if(frame.edited) v.trail.length=0
        sentMarks = []
      }
      if (o.mode !== 'finger') finger(null)
      else syncFinger(now)
      if (!busy && (now >= nextPoll || edits.length || impulses.length)) {
        nextPoll = now + (o.paused ? 100 : 0)
        poll()
      }
      if (o.mode !== 'flow') v.hover = null
      else if (v.hover) v.hover.radius = o.radius
      v.draw(o.grid, o.lines, o.display, o.mesh, o.trail, o.shaderScale)
      frames++
      if (!lastFps) lastFps = now
      if (now - lastFps >= 500) {
        fps = Math.round(frames * 1000 / (now - lastFps)); lastFps = now; frames = 0
        refresh = true
      }
      if (refresh || (!o.paused && now - lastReport >= 100)) { emit(); lastReport = now }
      id = requestAnimationFrame(tick)
    }
    id = requestAnimationFrame(tick)
    const pointers = new Map()
    let lastPinch = null, space = false
    const point = e => {
      const rect = canvas.getBoundingClientRect()
      return { x: e.clientX - rect.left, y: e.clientY - rect.top }
    }
    function pinch() {
      const [a, b] = Array.from(pointers.values())
      return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) }
    }
    function down(e) {
      if (e.button > 2) return
      e.preventDefault(); canvas.setPointerCapture(e.pointerId)
      const p=point(e), w=v.world(p.x,p.y), o=latest.current
      const station=hitStation(f.mesh,w.x,w.y,(e.pointerType==='touch'?9:4)/v.scale)
      const pan=e.button!==0 || space || o.mode==='pan'
      let gesture=null
      if(!pan && f.mesh){
        if(o.mode==='rotate' || (e.shiftKey && station!==null)) gesture='rotate'
        else if(o.mode==='body' && station!==null) gesture=station>.39?'bend':'move'
      }
      const source = !pan && !gesture && (o.mode === 'food' || o.mode === 'threat')
        ? { kind: 'source', type: o.mode, ...w, tolerance: Math.max(sourceRadius, (e.pointerType === 'touch' ? 11 : 6) / v.scale) }
        : null
      pointers.set(e.pointerId,{...p, color:pigments[colorIndex++ % pigments.length],pan, gesture, station, source})
      if (pan || gesture) finger(null)
      if(pointers.size===2){
        finger(null)
        if([...pointers.values()].some(t=>t.gesture)) edits.push({kind:'release'})
        for(const t of pointers.values()) { t.gesture=null; t.source=null }
        lastPinch=pinch()
      }else if(gesture) edits.push({kind:'hold'})
      else if (!pan && o.mode === 'finger') finger(p)
    }
    function move(e) {
      const next = point(e), prev = pointers.get(e.pointerId), o = latest.current
      const world = v.world(next.x, next.y)
      v.hover = o.mode === 'flow' && !space && !prev?.pan && pointers.size < 2 && e.pointerType !== 'touch'
        ? { ...world, radius: o.radius } : null
      if (!prev) {
        if (o.mode === 'finger' && !space && !pointers.size && e.pointerType !== 'touch') finger(next, true)
        const hit = hitStation(f.mesh,world.x,world.y,4/v.scale)
        canvas.dataset.hit = o.mode==='body' && hit!==null ? (hit>.39?'tail':'head') : ''
        return
      }
      pointers.set(e.pointerId, { ...prev, ...next })
      if (pointers.size >= 2 && lastPinch) {
        const cur = pinch()
        v.panX += cur.x - lastPinch.x; v.panY += cur.y - lastPinch.y
        v.zoomAt(cur.d / Math.max(1, lastPinch.d), cur.x, cur.y)
        lastPinch = cur; onZoom(v.zoom); return
      }
      if (prev.pan || space) { v.panX += next.x - prev.x; v.panY += next.y - prev.y; return }
      if (o.mode === 'finger' && !prev.gesture) { finger(next); return }
      if (prev.source) {
        if (Math.hypot(world.x - prev.source.x, world.y - prev.source.y) * v.scale > 8)
          pointers.get(e.pointerId).source = null
        return
      }
      if(prev.gesture){
        const before=v.world(prev.x,prev.y)
        if(prev.gesture==='move') edits.push({kind:'move',dx:world.x-before.x,dy:world.y-before.y})
        else if(prev.gesture==='bend') edits.push({kind:'bend',s:prev.station,x:world.x,y:world.y})
        else {
          const ax=before.x-f.x,ay=before.y-f.y,bx=world.x-f.x,by=world.y-f.y
          const delta=Math.hypot(ax,ay)*v.scale<4 ? (next.x-prev.x)*.02 : Math.atan2(ax*by-ay*bx,ax*bx+ay*by)
          edits.push({kind:'rotate',delta})
        }
        v.hover=null; return
      }
      if(o.mode==='body'){v.panX+=next.x-prev.x;v.panY+=next.y-prev.y;return}
      if (o.mode!=='flow' || o.paused || !o.strength || world.x < 0 || world.x > f.width || world.y < 0 || world.y > f.height) return
      const before = v.world(prev.x, prev.y)
      const dx = world.x - before.x, dy = world.y - before.y
      if (dx === 0 && dy === 0) return
      marks.push({ x: before.x, y: before.y, ex: world.x, ey: world.y, color: prev.color, radius: o.radius })
      const steps = clamp(Math.ceil(Math.hypot(dx, dy) / (o.radius * .45)), 1, 32)
      for (let n = 1; n <= steps; n++) {
        impulses.push([before.x + dx*n/steps, before.y + dy*n/steps,
          dx*20/steps, dy*20/steps, o.radius, o.strength/100])
      }
    }
    function up(e) {
      const pointer = pointers.get(e.pointerId)
      if (pointer) {
        const hover = e.type === 'pointerup' && e.pointerType !== 'touch' && !space &&
          latest.current.mode === 'finger' && pointers.size === 1
        finger(hover ? point(e) : null, hover)
      }
      if (pointer?.source && e.type === 'pointerup') edits.push(pointer.source)
      if (pointer?.gesture) edits.push({kind:'release'})
      pointers.delete(e.pointerId)
      if (pointers.size < 2 && lastPinch) {
        lastPinch = null
        for (const p of pointers.values()) p.pan = true
      }
      if (e.pointerType === 'touch') v.hover = null
    }
    function wheel(e) {
      e.preventDefault()
      const p = point(e), unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? v.h : 1
      v.zoomAt(Math.exp(-clamp(e.deltaY * unit, -300, 300) * .0018), p.x, p.y); onZoom(v.zoom)
    }
    function key(e) {
      if (e.code !== 'Space' || e.target.closest?.('input, button, a, textarea, select')) return
      e.preventDefault(); space = e.type === 'keydown'
      if (space) finger(null)
      canvas.classList.toggle('space-pan', space)
    }
    function blur() { finger(null); if([...pointers.values()].some(p=>p.gesture)) edits.push({kind:'release'}); space = false; pointers.clear(); lastPinch = null; canvas.classList.remove('space-pan') }
    function leave() { v.hover = null; finger(null) }
    function menu(e) { e.preventDefault() }
    const handlers = { pointerenter: move, pointerdown: down, pointermove: move, pointerup: up, pointercancel: up,
      lostpointercapture: up, pointerleave: leave, wheel, contextmenu: menu }
    for (const [type, fn] of Object.entries(handlers)) canvas.addEventListener(type, fn, { passive: false })
    window.addEventListener('keydown', key); window.addEventListener('keyup', key); window.addEventListener('blur', blur)
    return () => {
      canvas.classList.remove('finger-active')
      cancelAnimationFrame(id); observer.disconnect(); disposed = true; v.dispose(); engine.current = null
      for (const [type, fn] of Object.entries(handlers)) canvas.removeEventListener(type, fn)
      window.removeEventListener('keydown', key); window.removeEventListener('keyup', key); window.removeEventListener('blur', blur)
    }
  }, [width, height, revision, onZoom, report, onControl, onError])
  return <><div className="water-layer" ref={waterHost} aria-hidden="true" /><canvas ref={element} className={'tank ' + options.mode} aria-label={t('Интерактивный аквариум с плавающим головастиком')} /></>
}
