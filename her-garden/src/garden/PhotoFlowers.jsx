// Poppies, cosmos, buds and foliage drawn from the supplied photo asset library.
//
// All 17 cut-outs live in ONE texture (public/garden/atlas.webp, rects in src/garden-atlas.json),
// so every photo flower in the garden is one draw call, plus one for the 3D stems.
//
//  - "plant" sprites (full plants with their own stems) and "leaf" sprays stand on the ground
//    as upright cards that turn to face the camera around their stem and bend in the wind.
//  - "head" sprites (flower heads / buds only) sit on top of a real, lightweight 3D stem
//    (a camera-facing ribbon) that sways with exactly the same GPU wind as the head.
//  - Density falls off with distance from the camera path; beyond ~45 m the existing
//    point-sprite flowers take over, recoloured from the same photos.
import { useMemo, useEffect } from 'react'
import { useLoader } from '@react-three/fiber'
import * as THREE from 'three'
import atlas from '../garden-atlas.json'
import { windUniforms, windGLSL } from '../shaders/wind'
import { rng, noise2, heightAt, distToPathFast, PATH } from '../world/terrain'
import { SUN, FOG } from '../world/Landscape'
import { setHeads } from '../store'

const SPR = Object.fromEntries(atlas.sprites.map((s) => [s.name, s]))
const rectOf = (s) => [s.x / atlas.width, 1 - (s.y + s.h) / atlas.height, s.w / atlas.width, s.h / atlas.height]

// what each species is made of (all names are atlas sprites)
const POPPY = {
  warm: { plants: ['poppy_peach'], heads: ['poppy_coral'], buds: ['bud_peach', 'bud_poppy_coral'] },
  red: { plants: ['poppy_crimson'], heads: ['poppy_red', 'poppy_crimson_gold'], buds: ['bud_scarlet', 'bud_poppy_coral'] },
}
const COSMOS = ['cosmos_pink', 'cosmos_magenta', 'cosmos_white', 'cosmos_lavender']
// card height range (m) for full-plant sprites, tuned so their flower heads match the head sprites
const PLANT_H = { poppy_peach: [0.75, 1.05], poppy_crimson: [0.44, 0.6], bud_peach: [0.42, 0.6], bud_scarlet: [0.55, 0.8], bud_cosmos: [0.62, 0.92] }

const QUALITY = { low: { flowers: 9000, leaves: 5000 }, medium: { flowers: 16000, leaves: 9000 }, high: { flowers: 24000, leaves: 13000 } }

const fogNear = FOG.near.toFixed(1), fogFar = FOG.far.toFixed(1)
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t) }

/* ------------------------------------------------------------------ planting */
function plantGarden(q) {
  const R = rng(2024)
  const pts = PATH.getSpacedPoints(500)
  const cards = [], stems = [], heads = []
  const card = (o) => cards.push(o)

  // flowers: sampled around random points of the path, so they are densest where the camera goes
  let tries = 0
  while (cards.length < q.flowers && tries++ < q.flowers * 14) {
    const p = pts[Math.floor(R() * pts.length)]
    const a = R() * Math.PI * 2, r = 0.3 + Math.pow(R(), 1.6) * 44
    const x = p.x + Math.cos(a) * r, z = p.z + Math.sin(a) * r
    const dp = distToPathFast(x, z)
    if (dp < 0.5) continue
    // species drifts: poppies and cosmos each grow in their own soft patches
    const fp = noise2(x * 0.085 + 11.3, z * 0.085 - 4.1), fc = noise2(x * 0.085 - 27.7, z * 0.085 + 19.2)
    const wp = smooth(0.38, 0.62, fp), wc = smooth(0.4, 0.64, fc)
    if (R() > Math.max(wp, wc) * 0.88 + 0.1) continue
    const y = heightAt(x, z)
    const near = dp < 1.6 ? 0.72 : 1 // keep the way ahead open
    const bright = 0.9 + R() * 0.16
    const isPoppy = R() < wp / (wp + wc + 1e-5)
    if (isPoppy) {
      const pal = noise2(x * 0.045 + 5, z * 0.045 + 9) < 0.47 ? POPPY.red : POPPY.warm
      const roll = R()
      if (roll < 0.3) {
        const n = pal.plants[Math.floor(R() * pal.plants.length)], hr = PLANT_H[n]
        card({ s: SPR[n], x, y, z, h: (hr[0] + R() * (hr[1] - hr[0])) * near, bright, yaw: (R() - 0.5) * 0.5 })
      } else if (roll < 0.48) {
        const n = pal.buds[Math.floor(R() * pal.buds.length)]
        if (SPR[n].kind === 'plant') {
          const hr = PLANT_H[n]
          card({ s: SPR[n], x, y, z, h: (hr[0] + R() * (hr[1] - hr[0])) * near, bright, yaw: (R() - 0.5) * 0.5 })
        } else headOnStem(n, x, y, z, 0.38 + R() * 0.34, 0.13 + R() * 0.05, bright, 'poppy')
      } else {
        const n = pal.heads[Math.floor(R() * pal.heads.length)]
        headOnStem(n, x, y, z, (0.42 + R() * 0.42) * near, 0.21 + R() * 0.08, bright, 'poppy')
      }
    } else {
      if (R() < 0.15) {
        const hr = PLANT_H.bud_cosmos
        card({ s: SPR.bud_cosmos, x, y, z, h: (hr[0] + R() * (hr[1] - hr[0])) * near, bright, yaw: (R() - 0.5) * 0.5 })
      } else {
        // each patch has a dominant colour, with a few others mixed through it
        const dom = Math.floor(noise2(x * 0.05 - 3, z * 0.05 + 17) * 3.999 + 0.0001) % 4
        const n = COSMOS[R() < 0.7 ? dom : Math.floor(R() * 4)]
        headOnStem(n, x, y, z, (0.58 + R() * 0.42) * near, 0.19 + R() * 0.07, bright, 'cosmos')
      }
    }
  }

  function headOnStem(n, x, y, z, H, D, bright, type) {
    const s = SPR[n]
    const la = R() * Math.PI * 2, lm = 0.03 + R() * 0.1
    const lx = Math.cos(la) * lm, lz = Math.sin(la) * lm
    const flex = 0.16 * (H / 0.8)
    const w = (s.w >= s.h ? D : (D * s.w) / s.h), h = (s.w >= s.h ? (D * s.h) / s.w : D)
    const squash = type === 'cosmos' ? 0.78 + R() * 0.22 : 1 // cosmos faces seen a little from the side
    card({ s, x, y, z, w, h: h * squash, head: true, H, lx, lz, flex, bright, roll: (R() - 0.5) * (type === 'cosmos' ? 0.6 : 0.25) })
    stems.push({ x, y, z, H, lx, lz, flex, thick: type === 'cosmos' ? 0.0055 : 0.0075, tint: 0.85 + R() * 0.25 })
    if (distToPathFast(x, z) < 12) heads.push({ x: x + lx, y: y + H, z: z + lz, type, s: flex / 0.16 })
  }

  // foliage: poppy leaves under poppies, feathery cosmos leaves under cosmos, broad leaves between
  const nFlowers = cards.length
  tries = 0
  while (cards.length - nFlowers < q.leaves && tries++ < q.leaves * 8) {
    const p = pts[Math.floor(R() * pts.length)]
    const a = R() * Math.PI * 2, r = 0.3 + Math.pow(R(), 1.35) * 26
    const x = p.x + Math.cos(a) * r, z = p.z + Math.sin(a) * r
    const dp = distToPathFast(x, z)
    if (dp < 0.4) continue
    const fp = noise2(x * 0.085 + 11.3, z * 0.085 - 4.1), fc = noise2(x * 0.085 - 27.7, z * 0.085 + 19.2)
    const pick = R()
    const n = fp > 0.5 && pick < 0.7 ? 'leaf_poppy' : fc > 0.5 && pick < 0.7 ? 'leaf_cosmos' : R() < 0.55 ? 'leaf_broad' : 'leaf_stem'
    card({ s: SPR[n], x, y: heightAt(x, z), z, h: (0.26 + R() * 0.36) * (dp < 1.2 ? 0.7 : 1), bright: 0.72 + R() * 0.2, yaw: (R() - 0.5) * 1.1 })
  }
  return { cards, stems, heads }
}

/* ------------------------------------------------------------------ shaders */
const cardVert = /* glsl */ `
  ${windGLSL}
  attribute vec3 iPos;   // ground root
  attribute vec4 iRect;  // atlas uv rect
  attribute vec4 iSize;  // width, height (m), anchor u, anchor v
  attribute vec4 iStem;  // stem height (0 = stands on the ground), lean x, lean z, flex
  attribute vec4 iMisc;  // brightness, yaw jitter, roll, unused
  uniform vec3 uSun;
  varying vec2 vUv; varying float vFog; varying float vShade; varying float vBack;
  void main() {
    vec2 c = uv;
    vec2 local = vec2((c.x - iSize.z) * iSize.x, (c.y - iSize.w) * iSize.y);
    vec3 toCam = cameraPosition - iPos;
    float yaw = atan(toCam.x, toCam.z) + iMisc.y;
    vec3 fwd = vec3(sin(yaw), 0.0, cos(yaw));
    vec3 right = vec3(fwd.z, 0.0, -fwd.x);
    vec3 wp;
    if (iStem.x <= 0.0) {
      // upright card on the ground; the top bends most
      float bow = c.x - 0.5;
      wp = iPos + right * local.x + vec3(0.0, local.y, 0.0) - fwd * (bow * bow * iSize.x * 0.35);
      vec2 off = windAt(iPos.xz, c.y, iStem.w, uTime) + pointerPush(iPos.xz, c.y, iStem.w * 2.2);
      wp.xz += off;
      wp.y -= dot(off, off) * 0.6;
      vShade = mix(0.5, 1.0, smoothstep(0.0, 0.4, local.y)) * iMisc.x;
    } else {
      // flower head riding on the tip of its 3D stem (same wind maths as the stem)
      vec2 off = windAt(iPos.xz, 1.0, iStem.w, uTime) + pointerPush(iPos.xz, 1.0, iStem.w * 2.2);
      vec3 tip = iPos + vec3(iStem.y, iStem.x, iStem.z) + vec3(off.x, -dot(off, off) * 0.6, off.y);
      float cr = cos(iMisc.z), sr = sin(iMisc.z);
      vec2 l = vec2(cr * local.x - sr * local.y, sr * local.x + cr * local.y);
      wp = tip + right * l.x + vec3(0.0, l.y, 0.0) + fwd * 0.018;
      vShade = iMisc.x;
    }
    vec4 mv = viewMatrix * vec4(wp, 1.0);
    gl_Position = projectionMatrix * mv;
    vUv = iRect.xy + c * iRect.zw;
    vFog = smoothstep(${fogNear}, ${fogFar}, -mv.z);
    vBack = pow(max(dot(normalize(wp - cameraPosition), uSun), 0.0), 5.0);
  }
`
const cardFrag = /* glsl */ `
  uniform sampler2D uMap; uniform vec3 uFog; uniform vec3 uLight; uniform vec3 uGlow;
  varying vec2 vUv; varying float vFog; varying float vShade; varying float vBack;
  void main() {
    vec4 t = texture2D(uMap, vUv);
    if (t.a < 0.12) discard;
    // crisp, anti-aliased cut-out edges (alpha-to-coverage with the composer's MSAA)
    float a = clamp((t.a - 0.5) / max(fwidth(t.a), 1e-4) + 0.5, 0.0, 1.0);
    vec3 c = t.rgb * uLight * vShade;
    c += t.rgb * uGlow * vBack;  // light shining through petals and leaves toward the sun
    gl_FragColor = vec4(mix(c, uFog, vFog), a);
  }
`
const stemVert = /* glsl */ `
  ${windGLSL}
  attribute vec3 iPos; attribute vec4 iStem; attribute vec2 iLook; // thickness, tint
  uniform vec3 uSun;
  varying float vSide; varying float vK; varying float vFog; varying float vBack; varying float vTint;
  void main() {
    float k = uv.y;
    vec2 off = windAt(iPos.xz, k, iStem.w, uTime) + pointerPush(iPos.xz, k, iStem.w * 2.2);
    vec3 p = iPos + vec3(iStem.y * k * k, iStem.x * k, iStem.z * k * k) + vec3(off.x, -dot(off, off) * 0.6, off.y);
    vec3 tang = normalize(vec3(2.0 * iStem.y * k, iStem.x, 2.0 * iStem.z * k));
    vec3 side = normalize(cross(tang, normalize(cameraPosition - p)) + 1e-5);
    p += side * (uv.x - 0.5) * iLook.x * mix(1.15, 0.75, k);
    vec4 mv = viewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    vSide = uv.x; vK = k; vTint = iLook.y;
    vFog = smoothstep(${fogNear}, ${fogFar}, -mv.z);
    vBack = pow(max(dot(normalize(p - cameraPosition), uSun), 0.0), 5.0);
  }
`
const stemFrag = /* glsl */ `
  uniform vec3 uFog; uniform vec3 uLight; uniform vec3 uGlow; uniform vec3 uStemA; uniform vec3 uStemB;
  varying float vSide; varying float vK; varying float vFog; varying float vBack; varying float vTint;
  void main() {
    float r = vSide * 2.0 - 1.0;
    float round_ = 0.55 + 0.45 * sqrt(max(1.0 - r * r, 0.0));
    vec3 c = mix(uStemA, uStemB, vK) * vTint * round_ * uLight * mix(0.55, 1.0, smoothstep(0.0, 0.5, vK));
    c += uStemB * uGlow * vBack * (1.0 - abs(r)) * 1.4; // backlit rim
    gl_FragColor = vec4(mix(c, uFog, vFog), 1.0);
  }
`

/* ------------------------------------------------------------------ meshes */
function cardMesh(cards, tex, uniforms) {
  const base = new THREE.PlaneGeometry(1, 1, 2, 6)
  base.translate(0.5, 0.5, 0)
  const g = new THREE.InstancedBufferGeometry()
  g.index = base.index
  g.setAttribute('position', base.attributes.position)
  g.setAttribute('uv', base.attributes.uv)
  const n = cards.length
  const pos = new Float32Array(n * 3), rect = new Float32Array(n * 4), size = new Float32Array(n * 4), stem = new Float32Array(n * 4), misc = new Float32Array(n * 4)
  cards.forEach((c, i) => {
    const s = c.s
    const h = c.h, w = c.w ?? (h * s.w) / s.h
    pos.set([c.x, c.y - 0.01, c.z], i * 3)
    rect.set(rectOf(s), i * 4)
    size.set([w, h, s.ax, s.ay], i * 4)
    stem.set(c.head ? [c.H, c.lx, c.lz, c.flex] : [0, 0, 0, 0.16 * (h / 0.8)], i * 4)
    misc.set([c.bright, c.head ? 0 : c.yaw, c.roll || 0, 0], i * 4)
  })
  g.setAttribute('iPos', new THREE.InstancedBufferAttribute(pos, 3))
  g.setAttribute('iRect', new THREE.InstancedBufferAttribute(rect, 4))
  g.setAttribute('iSize', new THREE.InstancedBufferAttribute(size, 4))
  g.setAttribute('iStem', new THREE.InstancedBufferAttribute(stem, 4))
  g.setAttribute('iMisc', new THREE.InstancedBufferAttribute(misc, 4))
  g.instanceCount = n
  const m = new THREE.ShaderMaterial({
    vertexShader: cardVert, fragmentShader: cardFrag, side: THREE.DoubleSide,
    uniforms: { ...windUniforms, ...uniforms, uMap: { value: tex } },
  })
  m.alphaToCoverage = true
  const mesh = new THREE.Mesh(g, m)
  mesh.frustumCulled = false
  return mesh
}
function stemMesh(stems, uniforms) {
  const base = new THREE.PlaneGeometry(1, 1, 1, 10)
  base.translate(0.5, 0.5, 0)
  const g = new THREE.InstancedBufferGeometry()
  g.index = base.index
  g.setAttribute('position', base.attributes.position)
  g.setAttribute('uv', base.attributes.uv)
  const n = stems.length
  const pos = new Float32Array(n * 3), stem = new Float32Array(n * 4), look = new Float32Array(n * 2)
  stems.forEach((s, i) => {
    pos.set([s.x, s.y - 0.02, s.z], i * 3)
    stem.set([s.H, s.lx, s.lz, s.flex], i * 4)
    look.set([s.thick, s.tint], i * 2)
  })
  g.setAttribute('iPos', new THREE.InstancedBufferAttribute(pos, 3))
  g.setAttribute('iStem', new THREE.InstancedBufferAttribute(stem, 4))
  g.setAttribute('iLook', new THREE.InstancedBufferAttribute(look, 2))
  g.instanceCount = n
  const m = new THREE.ShaderMaterial({
    vertexShader: stemVert, fragmentShader: stemFrag, side: THREE.DoubleSide,
    uniforms: { ...windUniforms, ...uniforms, uStemA: { value: new THREE.Color('#3d5e1c') }, uStemB: { value: new THREE.Color('#7fa040') } },
  })
  const mesh = new THREE.Mesh(g, m)
  mesh.frustumCulled = false
  return mesh
}

export default function PhotoFlowers({ quality = 'high' }) {
  const tex = useLoader(THREE.TextureLoader, '/garden/atlas.webp')
  const { cards, stems } = useMemo(() => {
    tex.colorSpace = THREE.SRGBColorSpace
    tex.anisotropy = 4
    tex.needsUpdate = true
    const q = QUALITY[quality] || QUALITY.high
    const { cards, stems, heads } = plantGarden(q)
    setHeads('photo', heads)
    const uniforms = {
      uSun: { value: SUN },
      uFog: { value: FOG.color },
      uLight: { value: new THREE.Color('#ffe7c4').multiplyScalar(1.02) }, // warm golden-hour grade
      uGlow: { value: new THREE.Color('#ffb060').multiplyScalar(0.9) },
    }
    console.info('[garden] photo cards:', cards.length, ' 3D stems:', stems.length)
    return { cards: cardMesh(cards, tex, uniforms), stems: stemMesh(stems, uniforms) }
  }, [tex, quality])
  useEffect(() => () => setHeads('photo', []), [])
  return (
    <group>
      <primitive object={stems} />
      <primitive object={cards} />
    </group>
  )
}
