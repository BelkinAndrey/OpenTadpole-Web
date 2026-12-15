import React, { memo, useLayoutEffect, useRef } from 'react'
import { shape } from '../sim/tadpole.js'
import { drawTadpole } from '../sim/tadpole-drawing.js'
import { randomStream } from '../neural/network.js'

function paint(canvas, member, pose) {
  const stance=randomStream(member.pose)
  const angle=(stance()-.5)*.8
  const mesh=shape(pose || [(stance()-.5)*2.8,(stance()-.5)*3,(stance()-.5)*1.3,stance()-.5])
  let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity
  for(let i=0;i<mesh.length;i+=2) {
    const x=mesh[i],y=mesh[i+1]
    mesh[i]=x*Math.cos(angle)-y*Math.sin(angle)
    mesh[i+1]=x*Math.sin(angle)+y*Math.cos(angle)
    left=Math.min(left,mesh[i]);right=Math.max(right,mesh[i])
    top=Math.min(top,mesh[i+1]);bottom=Math.max(bottom,mesh[i+1])
  }
  const c=canvas.getContext('2d')
  const scale=Math.min(534/(right-left),222/(bottom-top))
  c.resetTransform()
  c.clearRect(0,0,600,260)
  c.translate(300,130)
  c.scale(stance()>.5?scale:-scale,scale)
  c.translate(-(left+right)/2,-(top+bottom)/2)
  drawTadpole(c,mesh,scale,false,member.look)
}

export default memo(function Portrait({member,pose}) {
  const canvas=useRef()
  useLayoutEffect(()=>paint(canvas.current,member,pose),[member,pose])
  return <canvas aria-hidden="true" ref={canvas} width="600" height="260"/>
})
