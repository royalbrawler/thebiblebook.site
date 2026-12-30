// "Your word is a lamp to my feet." The existing engraving, alive.
// Day: wind in the leaves, moving water, sun under the pointer. Night: the pointer carries a lamp.
import { still, dark, loop, fit, clamp, until, onResize } from './shared.js'

const vertex = `#version 300 es
in vec2 p; out vec2 v;
void main() { v = vec2(p.x * .5 + .5, .5 - p.y * .5); gl_Position = vec4(p, 0, 1); }`

const fragment = `#version 300 es
precision highp float;
uniform sampler2D art;
uniform vec2 res, m, gust;
uniform float t, night;
in vec2 v; out vec4 o;
float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float n(vec2 p) {
  vec2 i = floor(p), f = fract(p); f *= f * (3. - 2. * f);
  return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y);
}
float ramp(float a, float b, float x) { float k = clamp((x - a) / (b - a), 0., 1.); return k * k * (3. - 2. * k); }
void main() {
  float a = res.x / res.y;
  vec2 at = a < 3. ? vec2(.5 + (v.x - .5) * a / 3., v.y) : vec2(v.x, .54 + (v.y - .5) * 3. / a);
  at = .014 + at * .972;                    // spare edge, so swaying never runs off the picture
  vec2 uv = at;
  float dist = length((v - m) * vec2(a, 1.));

  // Where things are in the engraving: olive crown, cypresses, foreground grass.
  float crown = ramp(.41, .2, at.x) * ramp(.66, .34, at.y);
  float cypress = ramp(.865, .885, at.x) * ramp(.66, .1, at.y);
  float grass = ramp(.66, .95, at.y) * (ramp(.33, .1, at.x) + ramp(.7, .86, at.x));
  float leaf = crown + cypress * .6 + grass;
  float breeze = n(vec2(at.x * 7. - t * .55, at.y * 4. + t * .16)) - .5 + .55 * (n(vec2(at.x * 38. - t * 1.6, at.y * 30.)) - .5);
  uv += leaf * breeze * vec2(.0085, .0045);
  uv -= leaf * gust * exp(-dist * dist * 16.) * (.5 + n(at * vec2(90., 40.) + t * 3.));
  uv.x -= (m.x - .5) * .010 * ramp(.16, .5, abs(at.x - .5));

  vec3 raw = texture(art, uv).rgb;
  float hi = max(raw.r, max(raw.g, raw.b)), sat = hi - min(raw.r, min(raw.g, raw.b));
  float water = ramp(.765, .80, at.y) * ramp(.33, .37, at.x) * ramp(.70, .66, at.x) * ramp(.36, .24, sat) * ramp(.6, .76, hi);
  float ring = sin(dist * 70. - t * 5.) * exp(-dist * 7.);
  vec2 wave = vec2((n(vec2(at.x * 30. + t * .3, at.y * 160. - t * 1.2)) - .5) * .008,
                   sin(at.y * 420. + t * 1.8 + n(at * 40.) * 6.) * .0014 + ring * .003);
  vec3 c = texture(art, uv + wave * water).rgb;
  float glint = pow(n(at * vec2(120., 520.) + vec2(t * .6, -t * .9)), 8.) * water;
  float fog = n(vec2(at.x * 5. - t * .06, at.y * 9.)) * .6 + n(vec2(at.x * 11. + t * .08, at.y * 20.)) * .4;
  float mist = fog * ramp(.42, .62, at.y) * ramp(.88, .68, at.y) * ramp(.2, .38, at.x) * ramp(.86, .66, at.x);
  vec2 center = (v - vec2(.5, .46)) / vec2(.2, .4);
  float hush = exp(-dot(center, center));

  float lum = dot(c, vec3(.3, .55, .15));
  float sky = ramp(.66, .3, at.y) * ramp(.66, .84, lum);
  vec3 dim = vec3(.050, .086, .088) + pow(lum, 1.6) * vec3(.13, .205, .20);
  dim = mix(dim, mix(vec3(.040, .072, .088), vec3(.125, .190, .180), ramp(.0, .62, at.y)), sky * .85);
  vec2 grid = v * vec2(a, 1.) * 46., cell = floor(grid), spot = fract(grid) - .5 - (vec2(h(cell), h(cell + 9.)) - .5) * .7;
  dim += ramp(.09, .0, length(spot)) * step(.80, h(cell + 3.)) * (.45 + .55 * sin(t * (.6 + 2. * h(cell + 5.)) + h(cell) * 40.)) * sky * vec3(.95, .93, .8) * .9;
  dim = mix(dim, vec3(.17, .24, .23), mist * .35);
  // Day follows the mouse: cool dawn on the left, clear noon, golden hour, sunset on the right.
  float dawn = 1. - ramp(.0, .36, m.x), gold = ramp(.54, 1., m.x);
  vec3 day = mix(vec3(lum), c, .9);
  day = mix(day, vec3(1., .965, .885), mist * (.4 + .5 * dawn));
  day = mix(day, day * vec3(.80, .90, 1.06) + vec3(.035, .015, .045), dawn * .85);
  day = mix(day, mix(day, dim, .34) * vec3(1.20, .84, .62) + vec3(.12, .05, .01) * ramp(.0, .62, at.y), gold * .95);
  vec3 heat = mix(vec3(1., .93, .70), vec3(1., .66, .30), max(gold, dawn * .55));
  day += heat * (exp(-dist * dist * 260.) * .75 + exp(-dist * dist * 16.) * .30) * sky;      // the sun, hidden by hills
  day *= 1. + .22 * exp(-dist * dist * 2.6) * heat;
  day = mix(day, mix(vec3(1., .975, .91), vec3(1., .85, .66), gold), hush * (.5 + .12 * gold));
  day += glint * mix(vec3(.45), vec3(.95, .6, .3), gold);

  float flame = 1. + .10 * (n(vec2(t * 5., 2.)) - .5) + .05 * sin(t * 9.);
  float fall = exp(-dist * dist * 9. / flame) + .22 * exp(-dist * 2.4);
  vec3 dark = dim + c * vec3(1.18, .84, .47) * fall * (1. - .7 * hush);
  dark += glint * (fall * vec3(1.6, 1.1, .5) + .16);

  c = mix(day, dark, night);
  float dusk = 4. * night * (1. - night);
  c = mix(c, c * vec3(1.28, .80, .58) + vec3(.10, .03, .0) * ramp(.1, .7, at.y), dusk * .8);
  o = vec4(c, 1);
}`

export function create({ hero, signal }) {
  const canvas = document.createElement('canvas')
  const gl = canvas.getContext('webgl2', { antialias: false })
  if (!gl) return { update() {} }           // the flat picture stays
  until(signal, () => {
    canvas.remove()
    hero.classList.remove('alive')
    gl.getExtension('WEBGL_lose_context')?.loseContext()
  })
  const program = gl.createProgram()
  for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
    const shader = gl.createShader(type)
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader))
    gl.attachShader(program, shader)
  }
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program))
  gl.useProgram(program)
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
  const position = gl.getAttribLocation(program, 'p')
  gl.enableVertexAttribArray(position)
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0)
  const at = Object.fromEntries(['res', 'm', 'gust', 't', 'night'].map(key => [key, gl.getUniformLocation(program, key)]))

  const art = new Image()
  art.src = 'assets/valley.webp'
  art.decode().then(() => {
    if (signal.aborted) return
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture())
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, art)
    gl.generateMipmap(gl.TEXTURE_2D)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    hero.prepend(canvas)
    hero.classList.add('alive')
    onResize(hero, () => {
      fit(canvas, hero.clientWidth, hero.clientHeight)
      gl.viewport(0, 0, canvas.width, canvas.height)
    }, signal)
    loop(hero, draw, signal)
  }).catch(() => { /* No picture, no lamp. The title stays readable. */ })

  const lamp = { x: .3, y: .62 }, gust = { x: 0, y: 0 }
  let aim = null, touched = -1e9, night
  // The whole page counts: while you read, the light sits at the foot of the picture and follows you.
  const glow = document.createElement('div')
  glow.className = 'page-light'
  document.body.prepend(glow)
  until(signal, () => glow.remove())
  addEventListener('pointermove', event => {
    const box = hero.getBoundingClientRect()
    aim = { x: (event.clientX - box.left) / box.width, y: Math.min(1.04, (event.clientY - box.top) / box.height) }
    touched = performance.now()
    glow.style.transform = `translate(${event.clientX}px, ${event.clientY}px)`
    glow.style.setProperty('--hour', clamp(aim.x).toFixed(3))
    glow.style.opacity = dark() ? 1 : clamp(Math.abs(aim.x - .5) * 2.4 - .15)   // none at noon
  }, { passive: true, signal })
  function draw(now, step) {
    const time = still ? 0 : now
    // Left alone, the light wanders slowly along the valley.
    const target = aim && (still || performance.now() - touched < 5000) ? aim :
      still ? lamp : { x: .5 + .34 * Math.sin(now * .21), y: .66 + .14 * Math.sin(now * .33 + 1) }
    const ease = 1 - Math.exp(-step * 6)
    const dx = (target.x - lamp.x) * ease, dy = (target.y - lamp.y) * ease
    lamp.x += dx; lamp.y += dy
    gust.x += (clamp(dx * 1.1, -.02, .02) - gust.x) * .12
    gust.y += (clamp(dy * .8, -.02, .02) - gust.y) * .12
    const goal = dark() ? 1 : 0
    night = still || night === undefined ? goal : night + clamp(goal - night, -step / 1.9, step / 1.9)
    gl.uniform2f(at.res, canvas.width, canvas.height)
    gl.uniform2f(at.m, lamp.x, lamp.y)
    gl.uniform2f(at.gust, gust.x, gust.y)
    gl.uniform1f(at.t, time % 3600)
    gl.uniform1f(at.night, night)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
  }
  return { update() {} }
}
