import { speedRange, waterSize } from './fields.js'
import { rampPixels, seedPigment } from './pigment.js'
import { halfResponse } from './scents.js'

const header = '#version 300 es\nprecision highp float;\n'
const triangle =
  header +
  `
out vec2 uv;
void main() {
  uv = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(uv*2.-1.,0.,1.);
}`
const advance =
  header +
  `
in vec2 uv; out vec4 result;
uniform sampler2D field, dye;
uniform vec2 size;
uniform float dt;
uniform int marks;
uniform vec4 strokes[12]; // segment endpoints in cm
uniform vec4 colors[12];  // pigment and radius in cm
void main() {
  vec2 mid=uv-.5*dt*texture(field,uv).xy/size;
  vec2 back=uv-dt*texture(field,mid).xy/size;
  vec3 c=texture(dye,back).rgb;
  for(int i=0;i<marks;i++) {
    vec2 a=uv*size-strokes[i].xy, b=strokes[i].zw-strokes[i].xy;
    float t=clamp(dot(a,b)/max(dot(b,b),.0001),0.,1.);
    float d=length(a-b*t)/colors[i].a;
    c=mix(c,colors[i].rgb,.78*exp(-7.*d*d));
  }
  result=vec4(c,1.);
}`
const shade =
  header +
  `
in vec2 uv; out vec4 result;
uniform sampler2D field, dye, ramp, scent;
uniform int mode;
uniform float maxSpeed;
void main() {
  vec2 pos=vec2(uv.x,1.-uv.y);
  vec4 v=texture(field,pos);
  if(mode==0){
    vec3 ink=texture(dye,pos).rgb;
    vec3 light=1.-exp(-2.15*ink);
    result=vec4(vec3(.019,.046,.082)+light*.96,1.);
  }else if(mode==5){
    vec2 c=texture(scent,pos).rg;
    vec2 strength=c/(c+${halfResponse});
    vec3 rgb=vec3(11.,27.,37.) + strength.x*vec3(12.,179.,78.) + strength.y*vec3(212.,35.,33.);
    result=vec4(rgb/255.,1.);
  }else{
    float value=mode==1? length(v.xy)/maxSpeed : .5+.5*(mode==2?v.z/1.5:v.w);
    if(mode==4) value=.85*(1.-exp(-.42*length(v.xy)/maxSpeed-.048*abs(v.z)));
    result=texture(ramp,vec2(clamp(value,0.,1.),.5));
    if(mode==4) result.rgb+=vec3(.012,.036,.039)*(1.-distance(pos,vec2(.38,.31)));
  }
}`
const lines =
  header +
  `
uniform sampler2D field;
uniform vec2 size;
out float opacity;
float hash(float n){return fract(sin(n)*43758.546);}
void main(){
  float i=float(gl_InstanceID)+1.;
  vec2 p=vec2(hash(i*13.47),hash(i*79.81));
  for(int j=0;j<gl_VertexID;j++) p+=.072*texture(field,p).xy/size;
  float t=float(gl_VertexID)/12.;
  opacity=(.07+.38*t)*smoothstep(0.,2.,length(texture(field,p).xy));
  gl_Position=vec4(p.x*2.-1.,1.-p.y*2.,0.,1.);
}`
const lineColor =
  header +
  `
in float opacity; out vec4 result;
void main(){result=vec4(.76,.97,1.,opacity);}`

function program(gl, vertex, fragment) {
  const p = gl.createProgram()
  for (const [kind, source] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ]) {
    const s = gl.createShader(kind)
    gl.shaderSource(s, source)
    gl.compileShader(s)
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(s))
    gl.attachShader(p, s)
    gl.deleteShader(s)
  }
  gl.linkProgram(p)
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(p))
  const uniforms = {}
  for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) {
    const name = gl.getActiveUniform(p, i).name
    uniforms[name.replace('[0]', '')] = gl.getUniformLocation(p, name)
  }
  return { p, ...uniforms }
}

export class GLWater {
  constructor(canvas, gl, scene) {
    this.canvas = canvas
    this.gl = gl
    this.scene = scene
    this.textures = []
    const { nx, ny, width, height } = scene
    this.w = nx * 4
    this.h = ny * 4
    this.scale = 1
    const output = waterSize(scene, this.scale, true)
    canvas.width = output.width
    canvas.height = output.height
    this.transport = program(gl, triangle, advance)
    this.shading = program(gl, triangle, shade)
    this.lineShader = program(gl, lines, lineColor)
    this.vao = gl.createVertexArray()
    gl.bindVertexArray(this.vao)
    this.field = this.texture(nx, ny, gl.RGBA16F, gl.FLOAT, null)
    this.scent = this.texture(nx, ny, gl.RG16F, gl.FLOAT, null, gl.RG)
    this.blankScent = new Float32Array(nx * ny * 2)
    const seed = seedPigment(this.w, this.h, width / height)
    // Floating point feedback avoids trapping weak gradients after 8-bit rounding.
    const fp = gl.getExtension('EXT_color_buffer_float')
    this.dyeFormat = fp ? gl.RGBA16F : gl.RGBA8
    this.dyeType = fp ? gl.FLOAT : gl.UNSIGNED_BYTE
    const pixels = fp ? Float32Array.from(seed, (n) => n / 255) : seed
    this.dyes = [0, 1].map(() =>
      this.texture(this.w, this.h, this.dyeFormat, this.dyeType, pixels),
    )
    this.fbos = this.dyes.map((tex) => {
      const fb = gl.createFramebuffer()
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb)
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0)
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE)
        throw Error('Dye framebuffer unavailable')
      return fb
    })
    this.ramps = {}
    for (const mode of ['water', 'speed', 'curl', 'pressure'])
      this.ramps[mode] = this.texture(256, 1, gl.RGBA8, gl.UNSIGNED_BYTE, rampPixels(mode))
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    this.front = 0
    this.strokes = new Float32Array(48)
    this.colors = new Float32Array(48)
  }
  setScale(scale) {
    const { gl, scene, front } = this
    const w = scene.nx * 4 * scale, h = scene.ny * 4 * scale
    const resizeDye = index => {
      gl.bindTexture(gl.TEXTURE_2D, this.dyes[index])
      gl.texImage2D(gl.TEXTURE_2D, 0, this.dyeFormat, w, h, 0, gl.RGBA, this.dyeType, null)
    }
    // Resample the active dye into the spare texture before resizing the original.
    resizeDye(1 - front)
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.fbos[front])
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.fbos[1 - front])
    gl.blitFramebuffer(0, 0, this.w, this.h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.LINEAR)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    resizeDye(front)
    this.front = 1 - front
    this.w = w
    this.h = h
    this.scale = scale
    const output = waterSize(scene, scale, true)
    this.canvas.width = output.width
    this.canvas.height = output.height
  }
  texture(w, h, format, type, data, channels = this.gl.RGBA) {
    const gl = this.gl,
      tex = gl.createTexture()
    this.textures.push(tex)
    gl.bindTexture(gl.TEXTURE_2D, tex)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    gl.texImage2D(gl.TEXTURE_2D, 0, format, w, h, 0, channels, type, data)
    return tex
  }
  bind(unit, tex, location) {
    const gl = this.gl
    gl.activeTexture(gl.TEXTURE0 + unit)
    gl.bindTexture(gl.TEXTURE_2D, tex)
    gl.uniform1i(location, unit)
  }
  update(data, dt, strokes) {
    const gl = this.gl,
      { nx, ny, width, height } = this.scene,
      p = this.transport
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, this.field)
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, nx, ny, gl.RGBA, gl.FLOAT, data)
    if (!dt && !strokes.length) return
    // Each batch can contribute twelve independent stroke segments, including taps
    // from different gestures. Only the first pass advances physical time.
    for (let start = 0; start < Math.max(1, strokes.length); start += 12) {
      const back = 1 - this.front,
        count = Math.min(12, strokes.length - start)
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbos[back])
      gl.viewport(0, 0, this.w, this.h)
      gl.disable(gl.BLEND)
      gl.useProgram(p.p)
      this.bind(0, this.field, p.field)
      this.bind(1, this.dyes[this.front], p.dye)
      gl.uniform2f(p.size, width, height)
      gl.uniform1f(p.dt, start ? 0 : dt)
      gl.uniform1i(p.marks, count)
      if (count) {
        for (let i = 0; i < count; i++) {
          const m = strokes[start + i]
          this.strokes.set([m.x, m.y, m.ex, m.ey], 4 * i)
          this.colors.set([...m.color, m.radius], 4 * i)
        }
        gl.uniform4fv(p.strokes, this.strokes)
        gl.uniform4fv(p.colors, this.colors)
      }
      gl.drawArrays(gl.TRIANGLES, 0, 3)
      this.front = back
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
  }
  draw(mode, showLines) {
    const gl = this.gl,
      p = this.shading,
      { width, height } = this.scene
    gl.viewport(0, 0, this.canvas.width, this.canvas.height)
    gl.disable(gl.BLEND)
    gl.useProgram(p.p)
    this.bind(0, this.field, p.field)
    this.bind(1, this.dyes[this.front], p.dye)
    this.bind(2, this.ramps[mode] || this.ramps.speed, p.ramp)
    this.bind(3, this.scent, p.scent)
    if (mode === 'scent') {
      const { nx, ny, scent } = this.scene
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, nx, ny, gl.RG, gl.FLOAT, scent ?? this.blankScent)
    }
    gl.uniform1i(p.mode, ['ink', 'speed', 'curl', 'pressure', 'water', 'scent'].indexOf(mode))
    gl.uniform1f(p.maxSpeed, speedRange(width, height))
    gl.drawArrays(gl.TRIANGLES, 0, 3)
    if (showLines) {
      const line = this.lineShader
      gl.useProgram(line.p)
      this.bind(0, this.field, line.field)
      gl.uniform2f(line.size, width, height)
      gl.enable(gl.BLEND)
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA)
      gl.drawArraysInstanced(gl.LINE_STRIP, 0, 13, 800)
      gl.disable(gl.BLEND)
    }
  }
  dispose() {
    const gl = this.gl
    for (const p of [this.shading, this.transport, this.lineShader]) gl.deleteProgram(p.p)
    this.textures.forEach((t) => gl.deleteTexture(t))
    this.fbos.forEach((f) => gl.deleteFramebuffer(f))
    gl.deleteVertexArray(this.vao)
  }
}
