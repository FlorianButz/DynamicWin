import { useMemo } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { tod, MOON, NIGHT_TINT } from '../night/tod'
import { heightAt, groundColor, rng, fbm, noise2, NEAR, PATH, distToPathFast, driftAt, DRIFT_PALETTE, DETAIL_BAND } from './terrain'
import { windUniforms, windGLSL } from '../shaders/wind'

// golden hour: a low sun ahead and to the left of the walk, so flowers are backlit like the reference photos
export const SUN = new THREE.Vector3(-0.5, 0.2, -0.84).normalize()
export const FOG = { color: new THREE.Color('#e9c59a'), near: 18, far: 230 }
const fogNear = FOG.near.toFixed(1), fogFar = FOG.far.toFixed(1)

/** pixels per world unit at distance 1 — keeps sprite sizes physically correct on any screen */
export const spriteUniforms = { uScale: { value: 600 }, uFog: { value: FOG.color } }
export function SpriteScale() {
  const { size, camera, viewport } = useThree()
  useFrame(() => {
    spriteUniforms.uScale.value = (size.height * viewport.dpr) / (2 * Math.tan((camera.fov * Math.PI) / 360))
  })
  return null
}

/* ---------------------------------------------------------------- ground */
export function Terrain() {
  const geo = useMemo(() => {
    const g = new THREE.PlaneGeometry(700, 700, 260, 260)
    g.rotateX(-Math.PI / 2)
    g.translate(0, 0, -25)
    const p = g.attributes.position, col = new Float32Array(p.count * 3), c = new THREE.Color()
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i), h = heightAt(x, z)
      p.setY(i, h)
      groundColor(x, z, h, c).toArray(col, i * 3)
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3))
    g.computeVertexNormals()
    return g
  }, [])
  return (
    <mesh geometry={geo} receiveShadow>
      <meshStandardMaterial vertexColors roughness={1} metalness={0} />
    </mesh>
  )
}

/* ---------------------------------------------------------------- grass between the flowers */
const grassVert = /* glsl */ `
  ${windGLSL}
  attribute vec4 aOffset;
  attribute vec3 aShape;
  varying float vK; varying float vSeed; varying float vFog; varying float vLight; varying float vBack;
  uniform vec3 uSun;
  void main() {
    float k = position.y;
    vec3 p = vec3(position.x * aShape.y * (1.0 - k * 0.85), k * aShape.x, 0.0);
    float c = cos(aOffset.w), s = sin(aOffset.w);
    p = vec3(c * p.x - s * p.z, p.y, s * p.x + c * p.z);
    vec3 wp = aOffset.xyz + p;
    float flex = 0.5 * aShape.x;
    vec2 off = windAt(aOffset.xz, k, flex, uTime) + pointerPush(aOffset.xz, k, flex * 1.8);
    wp.xz += off;
    wp.y -= dot(off, off) * 0.5;
    vK = k; vSeed = aShape.z;
    vec3 n = normalize(vec3(-s, 0.35, c));
    vLight = 0.55 + 0.45 * abs(dot(n, uSun));
    vBack = pow(max(dot(normalize(wp - cameraPosition), uSun), 0.0), 5.0) * k;
    vec4 mv = viewMatrix * vec4(wp, 1.0);
    vFog = smoothstep(${fogNear}, ${fogFar}, -mv.z);
    gl_Position = projectionMatrix * mv;
  }
`
const grassFrag = /* glsl */ `
  varying float vK; varying float vSeed; varying float vFog; varying float vLight; varying float vBack;
  uniform vec3 uFog;
  void main() {
    vec3 base = mix(vec3(0.06, 0.2, 0.04), vec3(0.14, 0.34, 0.07), vSeed);
    vec3 tip = mix(vec3(0.42, 0.68, 0.2), vec3(0.64, 0.76, 0.3), vSeed * vSeed);
    vec3 col = pow(mix(base, tip, pow(max(vK, 0.0), 0.9)), vec3(2.2)) * vLight;
    col += vec3(0.75, 0.62, 0.22) * vBack * 0.9; // sunlight through the blades
    gl_FragColor = vec4(mix(col, uFog, vFog), 1.0);
  }
`
export function Grass({ count = 140000 }) {
  const mesh = useMemo(() => {
    const blade = new THREE.BufferGeometry()
    const segs = 4, pos = [], idx = []
    for (let i = 0; i <= segs; i++) {
      const k = i / segs
      pos.push(-0.5, k, 0, 0.5, k, 0)
      if (i < segs) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2)
    }
    pos.push(0, 1.04, 0)
    idx.push(segs * 2, segs * 2 + 1, segs * 2 + 2)
    blade.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    blade.setIndex(idx)
    const g = new THREE.InstancedBufferGeometry().copy(blade)
    const R = rng(31)
    const off = new Float32Array(count * 4), shp = new Float32Array(count * 3)
    let n = 0
    for (let tries = 0; n < count && tries < count * 4; tries++) {
      const pp = PATH.getPointAt(R())
      const x = pp.x + (R() - 0.5) * 2 * (DETAIL_BAND + 3), z = pp.z + (R() - 0.5) * 3
      off.set([x, heightAt(x, z) - 0.02, z, R() * Math.PI], n * 4)
      shp.set([0.14 + R() * 0.26, 0.03 + R() * 0.022, R()], n * 3)
      n++
    }
    g.setAttribute('aOffset', new THREE.InstancedBufferAttribute(off, 4))
    g.setAttribute('aShape', new THREE.InstancedBufferAttribute(shp, 3))
    g.instanceCount = n
    const mat = new THREE.ShaderMaterial({
      vertexShader: grassVert, fragmentShader: grassFrag, side: THREE.DoubleSide,
      uniforms: { ...windUniforms, uSun: { value: SUN }, uFog: { value: FOG.color } },
    })
    const m = new THREE.Mesh(g, mat)
    m.frustumCulled = false
    return m
  }, [count])
  return <primitive object={mesh} />
}

/* ---------------------------------------------------------------- point-sprite flowers in a 3D volume */
// Every sprite is drawn as a real flower in the fragment shader: n petals of its own shape,
// a contrasting centre, shading from base to tip. They float at stem height (0.25–1.4 m), so the
// garden has depth: near sprites tower beside you, far ones knit into a colourful carpet.
const spriteFlowerVert = /* glsl */ `
  ${windGLSL}
  uniform float uScale;
  attribute vec3 aCol, aCentre;
  attribute vec4 aShape; // size (m), petals, roundness, rotation
  attribute float aStem;
  varying vec3 vCol, vCentre; varying vec3 vShape; varying float vFog; varying float vGlow;
  void main() {
    vec3 p = position;
    vec2 root = p.xz;
    float k = clamp(aStem / 1.2, 0.2, 1.2);
    vec2 off = windAt(root, k, 0.16 * aStem, uTime) + pointerPush(root, k, 0.35 * aStem);
    p.xz += off;
    vec4 mv = viewMatrix * vec4(p, 1.0);
    float d = -mv.z;
    gl_PointSize = clamp(aShape.x * uScale / d, 0.0, 180.0);
    if (gl_PointSize < 1.2) gl_PointSize = d > 300.0 ? 0.0 : 1.2;
    vFog = smoothstep(${fogNear}, ${fogFar}, d);
    vGlow = uPointerOn * smoothstep(2.4, 0.0, length(root - uPointer.xz));
    vCol = aCol; vCentre = aCentre; vShape = aShape.yzw;
    gl_Position = projectionMatrix * mv;
  }
`
const spriteFlowerFrag = /* glsl */ `
  uniform vec3 uFog;
  varying vec3 vCol, vCentre; varying vec3 vShape; varying float vFog; varying float vGlow;
  void main() {
    vec2 q = gl_PointCoord * 2.0 - 1.0;
    q.y = -q.y;
    float r = length(q);
    float a = atan(q.y, q.x) + vShape.z;
    float n = vShape.x;
    // petal outline: lobes around the centre, roundness controls pointed vs rounded petals
    float lobe = pow(abs(cos(a * n * 0.5)), vShape.y);
    float edge = 0.32 + 0.68 * lobe;
    if (r > edge) discard;
    float centreR = 0.26;
    vec3 c;
    if (r < centreR) {
      c = vCentre * (0.75 + 0.5 * (1.0 - r / centreR)) ;
    } else {
      float t = (r - centreR) / (edge - centreR);
      c = vCol * (0.62 + 0.5 * t) * (0.85 + 0.15 * lobe);
      c *= 1.0 - 0.25 * smoothstep(0.85, 1.0, r / edge);
    }
    c *= 1.0 + vGlow * 0.4;
    gl_FragColor = vec4(mix(c, uFog, vFog), 1.0);
  }
`
const SPRITE_SPECIES = [
  // petal colour(s), centre, petals, roundness, size range, stem range, weight
  { cols: ['#e3361c', '#b5141c', '#f0643c', '#f4a07c'], centre: '#24121a', n: 4, round: 0.6, size: [0.12, 0.2], stem: [0.6, 1.0], w: 1 },   // poppy
  { cols: ['#f07aa0', '#ff9cc0', '#e2557e'], centre: '#c03a60', n: 10, round: 0.9, size: [0.1, 0.16], stem: [0.5, 0.9], w: 0.8 }, // rose
  { cols: ['#fbfbf4'], centre: '#f2c21b', n: 16, round: 2.5, size: [0.08, 0.13], stem: [0.35, 0.7], w: 1 },          // daisy
  { cols: ['#ffc21a'], centre: '#3a2210', n: 18, round: 3.0, size: [0.2, 0.34], stem: [1.1, 1.5], w: 0.45 },          // sunflower
  { cols: ['#8a6ad2', '#7a5ac8'], centre: '#6a4ab8', n: 8, round: 4, size: [0.06, 0.1], stem: [0.5, 1.0], w: 0.9 },   // lavender tufts
  { cols: ['#3f68e0', '#5a7fe8'], centre: '#3a2a7a', n: 9, round: 1.8, size: [0.07, 0.11], stem: [0.45, 0.8], w: 0.8 },  // cornflower
  { cols: ['#f4a2c8', '#c8175e', '#f6f0ec', '#c792e0'], centre: '#f2b81c', n: 8, round: 0.8, size: [0.1, 0.16], stem: [0.7, 1.2], w: 0.9 }, // cosmos
  { cols: ['#f4921a', '#f7a81e'], centre: '#e07a10', n: 14, round: 0.7, size: [0.08, 0.12], stem: [0.35, 0.6], w: 0.8 },   // marigold
  { cols: ['#ffffff', '#fff4e0'], centre: '#f2e8c0', n: 6, round: 0.7, size: [0.08, 0.12], stem: [0.5, 0.8], w: 0.6 },     // white tulip
  { cols: ['#6a3fc8', '#8050d8'], centre: '#f2c23a', n: 6, round: 1.0, size: [0.1, 0.14], stem: [0.6, 0.95], w: 0.6 },     // iris
  { cols: ['#ffe14a', '#ff9ec8', '#9fc4ff', '#c79cff', '#ffffff'], centre: '#f0b020', n: 5, round: 0.8, size: [0.04, 0.07], stem: [0.2, 0.4], w: 1.4 }, // meadow
]
const DRIFT_TO_SPECIES = [0, 1, 4, 3, 2, 5, 6, 7] // DRIFT_PALETTE index -> sprite species
export function SpriteFlowers({ count = 360000 }) {
  const pts = useMemo(() => {
    const R = rng(55)
    const cols = SPRITE_SPECIES.map((s) => s.cols.map((h) => new THREE.Color(h)))
    const pos = new Float32Array(count * 3), col = new Float32Array(count * 3), cen = new Float32Array(count * 3)
    const shape = new Float32Array(count * 4), stem = new Float32Array(count)
    const wsum = SPRITE_SPECIES.reduce((a, s) => a + s.w, 0)
    let n = 0
    for (let tries = 0; n < count && tries < count * 4; tries++) {
      // a huge garden around the path: dense near, continuing to the horizon
      const ang = R() * Math.PI * 2, rad = 1.5 + Math.pow(R(), 2.1) * 300
      const base = PATH.getPointAt(R())
      const x = base.x + Math.cos(ang) * rad, z = base.z + Math.sin(ang) * rad
      const dp = distToPathFast(x, z)
      if (dp < 4) continue
      if (dp < 9 && R() < 0.6) continue // close to the lens the photo flowers and 3D flowers do the work
      const dr = driftAt(x, z)
      let si
      if (R() < 0.55 + 0.35 * dr.amount) si = DRIFT_TO_SPECIES[dr.idx]
      else {
        let t = R() * wsum
        si = 0
        while (t > SPRITE_SPECIES[si].w) { t -= SPRITE_SPECIES[si].w; si++ }
      }
      if (si === 3 && dp < 22) si = 0 // tall sunflower dots only far away, never as a wall beside the walk
      const sp = SPRITE_SPECIES[si]
      const c = cols[si][Math.floor(R() * cols[si].length)].clone().multiplyScalar(0.85 + R() * 0.25)
      const ce = new THREE.Color(sp.centre)
      const st = (sp.stem[0] + R() * (sp.stem[1] - sp.stem[0])) * (si === 10 ? 1 : 1.25)
      pos.set([x, heightAt(x, z) + st, z], n * 3)
      col.set([c.r, c.g, c.b], n * 3)
      cen.set([ce.r, ce.g, ce.b], n * 3)
      shape.set([(sp.size[0] + R() * (sp.size[1] - sp.size[0])) * 1.6, sp.n, sp.round, R() * 6.28], n * 4)
      stem[n] = st
      n++
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(pos.slice(0, n * 3), 3))
    g.setAttribute('aCol', new THREE.BufferAttribute(col.slice(0, n * 3), 3))
    g.setAttribute('aCentre', new THREE.BufferAttribute(cen.slice(0, n * 3), 3))
    g.setAttribute('aShape', new THREE.BufferAttribute(shape.slice(0, n * 4), 4))
    g.setAttribute('aStem', new THREE.BufferAttribute(stem.slice(0, n), 1))
    const mat = new THREE.ShaderMaterial({ vertexShader: spriteFlowerVert, fragmentShader: spriteFlowerFrag, uniforms: { ...windUniforms, ...spriteUniforms } })
    const p = new THREE.Points(g, mat)
    p.frustumCulled = false
    console.info('[garden] sprite flowers:', n)
    return p
  }, [count])
  return <primitive object={pts} />
}

/* ---------------------------------------------------------------- leaf sprites: foliage filling the volume */
const leafVert = /* glsl */ `
  ${windGLSL}
  uniform float uScale;
  attribute vec4 aLeaf; // size, rotation, shade, height
  varying float vRot; varying float vShade; varying float vFog;
  void main() {
    vec3 p = position;
    float k = clamp(aLeaf.w / 0.8, 0.1, 1.0);
    p.xz += windAt(p.xz, k, 0.12, uTime) + pointerPush(p.xz, k, 0.25);
    vec4 mv = viewMatrix * vec4(p, 1.0);
    float d = -mv.z;
    gl_PointSize = d > 120.0 ? 0.0 : clamp(aLeaf.x * uScale / d, 0.0, 160.0);
    vRot = aLeaf.y + sin(uTime * 2.0 + p.x * 3.0) * 0.12; // leaves flutter
    vShade = aLeaf.z;
    vFog = smoothstep(${fogNear}, ${fogFar}, d);
    gl_Position = projectionMatrix * mv;
  }
`
const leafFrag = /* glsl */ `
  uniform vec3 uFog;
  varying float vRot; varying float vShade; varying float vFog;
  void main() {
    vec2 q = gl_PointCoord * 2.0 - 1.0;
    float c = cos(vRot), s = sin(vRot);
    q = vec2(c * q.x - s * q.y, s * q.x + c * q.y);
    // pointed oval leaf with a midrib
    float w = 0.42 * (1.0 - q.y * q.y);
    if (abs(q.x) > w || abs(q.y) > 0.98) discard;
    vec3 dark = vec3(0.025, 0.12, 0.03), light = vec3(0.17, 0.42, 0.1);
    vec3 col = mix(dark, light, vShade) * (0.75 + 0.35 * (q.y * 0.5 + 0.5));
    col *= 1.0 - 0.35 * smoothstep(0.03, 0.0, abs(q.x));
    col *= 0.85 + 0.15 * (1.0 - abs(q.x) / w);
    gl_FragColor = vec4(mix(col, uFog, vFog), 1.0);
  }
`
export function LeafSprites({ count = 220000 }) {
  const pts = useMemo(() => {
    const R = rng(77)
    const pos = new Float32Array(count * 3), leaf = new Float32Array(count * 4)
    let n = 0
    for (let tries = 0; n < count && tries < count * 3; tries++) {
      const ang = R() * Math.PI * 2, rad = 1.5 + Math.pow(R(), 1.5) * 90
      const base = PATH.getPointAt(R())
      const x = base.x + Math.cos(ang) * rad, z = base.z + Math.sin(ang) * rad
      if (distToPathFast(x, z) < 1.0) continue
      const h = 0.05 + Math.pow(R(), 1.4) * 0.75
      pos.set([x, heightAt(x, z) + h, z], n * 3)
      leaf.set([0.09 + R() * 0.16, R() * 6.28, R() * (0.4 + 0.6 * h), h], n * 4)
      n++
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(pos.slice(0, n * 3), 3))
    g.setAttribute('aLeaf', new THREE.BufferAttribute(leaf.slice(0, n * 4), 4))
    const mat = new THREE.ShaderMaterial({ vertexShader: leafVert, fragmentShader: leafFrag, uniforms: { ...windUniforms, ...spriteUniforms } })
    const p = new THREE.Points(g, mat)
    p.frustumCulled = false
    return p
  }, [count])
  return <primitive object={pts} />
}

/* ---------------------------------------------------------------- sky and clouds */
export function Sky() {
  const mat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        side: THREE.BackSide, depthWrite: false, fog: false,
        uniforms: { uSun: { value: SUN }, uMoon: { value: MOON }, uDusk: tod.uDusk, uNight: tod.uNight, uTint: { value: NIGHT_TINT } },
        vertexShader: `varying vec3 vD; void main(){ vD = normalize(position); vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }`,
        fragmentShader: `uniform vec3 uSun, uMoon, uTint; uniform float uDusk, uNight; varying vec3 vD;
          float hash3(vec3 p){ return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
          void main(){
            float h = max(vD.y, -0.05);
            float sd = max(dot(vD, uSun), 0.0);
            vec3 zen = vec3(0.45, 0.58, 0.8), mid = vec3(0.98, 0.8, 0.62), hor = mix(vec3(1.0, 0.8, 0.56), vec3(1.0, 0.68, 0.38), pow(sd, 3.0));
            vec3 c = mix(hor, mid, smoothstep(0.0, 0.12, h));
            c = mix(c, zen, pow(smoothstep(0.08, 0.75, h), 0.9));
            c += vec3(1.0, 0.72, 0.4) * pow(sd, 6.0) * 0.26 + vec3(1.0, 0.85, 0.6) * pow(sd, 60.0) * 0.6 + vec3(1.0, 0.95, 0.8) * pow(sd, 1800.0) * 3.0 * (1.0 - uNight);
            // sunset: the horizon burns orange-red, the sky above turns pink and violet
            vec3 dh = mix(vec3(1.0, 0.5, 0.26), vec3(1.0, 0.36, 0.2), pow(sd, 2.0)), dm = vec3(0.92, 0.46, 0.5), dz = vec3(0.3, 0.27, 0.55);
            vec3 cd = mix(dh, dm, smoothstep(0.0, 0.14, h));
            cd = mix(cd, dz, pow(smoothstep(0.1, 0.7, h), 0.8));
            cd += vec3(1.0, 0.55, 0.25) * pow(sd, 5.0) * 0.4;
            c = mix(c, cd, uDusk);
            vec3 lin = pow(c, vec3(2.2));
            // night: deep blue sky, stars and the moon (written so they come out right after the moonlight grade)
            vec3 nz = vec3(0.012, 0.016, 0.045), nh = vec3(0.05, 0.07, 0.14);
            vec3 nl = mix(nh, nz, pow(smoothstep(0.0, 0.6, h), 0.7)) / uTint;
            vec3 Vn = normalize(vD); vec3 g = Vn * 320.0; vec3 cell = floor(g); float r = hash3(cell);
            float star = step(0.9965, r) * smoothstep(0.5, 0.0, length(fract(g) - 0.5)) * (1.5 + 4.0 * hash3(cell + 7.0)) * smoothstep(0.03, 0.2, h);
            float md = dot(Vn, uMoon);
            float moon = smoothstep(0.99955, 0.99962, md);
            // a few soft grey "seas" on the moon's face
            vec3 mq = Vn - uMoon * md;
            float sea = smoothstep(0.004, 0.012, length(mq * 1.0 - vec3(0.006, 0.004, 0.0))) * 0.25 + smoothstep(0.003, 0.009, length(mq + vec3(0.007, -0.005, 0.003))) * 0.2 + 0.55;
            vec3 moonC = vec3(1.0, 0.97, 0.9) * moon * 3.2 * sea;
            nl += vec3(star) + moonC + (vec3(0.6, 0.65, 0.8) * pow(max(md, 0.0), 2500.0) * 0.35 + vec3(0.3, 0.36, 0.55) * pow(max(md, 0.0), 40.0) * 0.12) / uTint;
            lin = mix(lin, nl, uNight);
            gl_FragColor = vec4(lin, 1.0);
          }`,
      }),
    []
  )
  return <mesh material={mat} scale={900} renderOrder={-10}><sphereGeometry args={[1, 48, 24]} /></mesh>
}

function cloudTexture() {
  const c = document.createElement('canvas')
  c.width = 512
  c.height = 256
  const g = c.getContext('2d'), R = rng(3)
  for (let i = 0; i < 26; i++) {
    const x = 90 + R() * 330, y = 120 + (R() - 0.3) * 70, r = 35 + R() * 60
    const grd = g.createRadialGradient(x, y - r * 0.2, 0, x, y, r)
    grd.addColorStop(0, 'rgba(255,255,255,0.95)')
    grd.addColorStop(0.55, 'rgba(250,252,255,0.7)')
    grd.addColorStop(1, 'rgba(235,242,250,0)')
    g.fillStyle = grd
    g.beginPath()
    g.arc(x, y, r, 0, Math.PI * 2)
    g.fill()
  }
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}
const CLOUD_DUSK = new THREE.Color('#ff9a8a')
export function Clouds() {
  const tex = useMemo(cloudTexture, [])
  const clouds = useMemo(() => {
    const R = rng(12)
    return Array.from({ length: 18 }, () => {
      const a = R() * Math.PI * 2, d = 300 + R() * 250
      return { x: Math.cos(a) * d, y: 110 + R() * 90, z: Math.sin(a) * d - 40, s: 110 + R() * 120, speed: 0.6 + R() * 0.9, o: 0.7 + R() * 0.25 }
    })
  }, [])
  const refs = useMemo(() => [], [])
  useFrame((_, dt) => {
    clouds.forEach((c, i) => {
      c.x += c.speed * dt
      if (c.x > 560) c.x = -560
      const r = refs[i]
      if (!r) return
      r.position.set(c.x, c.y, c.z)
      // sunset paints the clouds pink, and they thin out after dark so the moon and stars show
      r.material.opacity = c.o * (1 - 0.85 * tod.uNight.value)
      r.material.color.set('#ffd2b0').lerp(CLOUD_DUSK, tod.uDusk.value)
    })
  })
  return clouds.map((c, i) => (
    <sprite key={i} ref={(r) => (refs[i] = r)} position={[c.x, c.y, c.z]} scale={[c.s, c.s * 0.45, 1]} renderOrder={-5}>
      <spriteMaterial map={tex} color="#ffd2b0" transparent opacity={c.o} depthWrite={false} fog={false} />
    </sprite>
  ))
}
