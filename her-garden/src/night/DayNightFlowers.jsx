import { useMemo } from 'react'
import { useLoader } from '@react-three/fiber'
import * as THREE from 'three'
import { rng, heightAt, PATH } from '../world/terrain'
import { windUniforms, windGLSL } from '../shaders/wind'
import { FOG } from '../world/Landscape'
import { tod } from './tod'
import ATLAS from './daynight-atlas.json'
import { ARCS, arcCentre } from './Reel'

// [atlas name, share, size range (m), lift above ground (m)]
const KINDS = [
  ['rose', 0.16, [0.34, 0.5], 0.28], ['peony', 0.12, [0.36, 0.52], 0.24], ['tulip', 0.12, [0.3, 0.44], 0.26],
  ['ranunculus', 0.1, [0.3, 0.44], 0.24], ['marigold', 0.1, [0.3, 0.44], 0.22], ['lotus', 0.08, [0.36, 0.5], 0.22],
  ['lavender', 0.12, [0.45, 0.65], 0.12], ['mogra', 0.1, [0.32, 0.46], 0.2], ['leaves', 0.1, [0.5, 0.75], 0.0],
]

/** real-looking flowers by day; as the sun goes down each one turns into its glowing night twin */
const HERO = 18   // flowers in each bouquet the camera circles
export default function DayNightFlowers({ count = 950 + HERO * 2, from = 0.165, to = 0.305 }) {
  const tex = useLoader(THREE.TextureLoader, '/night/daynight-atlas.png')
  const mesh = useMemo(() => {
    tex.colorSpace = THREE.SRGBColorSpace
    tex.anisotropy = 8
    const R = rng(4242), g = new THREE.InstancedBufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0]), 3))
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), 2))
    g.setIndex([0, 1, 2, 0, 2, 3])
    const iPos = new Float32Array(count * 4), iA = new Float32Array(count * 4), iB = new Float32Array(count * 4), iK = new Float32Array(count * 4)
    const a = new THREE.Vector3(), b = new THREE.Vector3()
    const tot = KINDS.reduce((s, k) => s + k[1], 0)
    const rect = (r) => [r.u0, 1 - r.v1, r.u1 - r.u0, r.v1 - r.v0]       // texture rows are flipped
    for (let i = 0; i < count; i++) {
      let pick = R() * tot, k = 0
      while (pick > KINDS[k][1]) pick -= KINDS[k++][1]
      const [name, , [s0, s1], lift] = KINDS[k], at = ATLAS[name]
      let x, z, big = 1
      if (i < HERO * 2) {           // the bouquets the camera orbits: a tight, slightly larger cluster
        const C = arcCentre(ARCS[i < HERO ? 0 : 1]), an = R() * Math.PI * 2, rr = Math.sqrt(R()) * 0.75
        x = C.x + Math.cos(an) * rr; z = C.z + Math.sin(an) * rr; big = 1.2
      } else {
        const u = from + R() * (to - from)
        PATH.getPointAt(u, a); PATH.getTangentAt(u, b)
        const side = (R() < 0.5 ? -1 : 1) * (0.5 + Math.pow(R(), 1.8) * 6.5)
        x = a.x - b.z * side + (R() - 0.5) * 0.5; z = a.z + b.x * side + (R() - 0.5) * 0.5
      }
      iPos.set([x, heightAt(x, z) + lift * (0.6 + R() * 0.8), z, (s0 + R() * (s1 - s0)) * big], i * 4)
      iA.set(rect(at.day), i * 4); iB.set(rect(at.night), i * 4)
      iK.set([at.aspect, R(), name === 'leaves' ? 0.6 : 1, R() < 0.5 ? -1 : 1], i * 4)
    }
    for (const [n, arr] of [['iPos', iPos], ['iA', iA], ['iB', iB], ['iK', iK]]) g.setAttribute(n, new THREE.InstancedBufferAttribute(arr, 4))
    g.instanceCount = count
    const m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: true, alphaTest: 0.5, side: THREE.DoubleSide,
      uniforms: { ...windUniforms, uMap: { value: tex }, uNight: tod.uNight, uDusk: tod.uDusk, uFog: { value: FOG.color } },
      vertexShader: /* glsl */ `${windGLSL}
        uniform float uNight;
        attribute vec4 iPos, iA, iB, iK;
        varying vec2 vA, vB; varying float vT, vGlow, vDepth;
        void main(){
          // each flower turns into its night twin at its own moment as darkness falls
          vT = smoothstep(0.0, 1.0, (uNight - 0.15 - iK.y * 0.45) / 0.3);
          vGlow = iK.z;
          float s = iPos.w;
          vec3 root = iPos.xyz;
          vec3 toCam = cameraPosition - root; toCam.y = 0.0; toCam = normalize(toCam);
          vec3 right = vec3(toCam.z, 0.0, -toCam.x);
          float x = position.x * iK.w;                       // half of them mirrored, for variety
          vec3 p = root + right * x * s * iK.x + vec3(0.0, position.y * s, 0.0);
          p.xz += windAt(root.xz, position.y, 0.1, uTime);
          vA = vec2(iA.x + uv.x * iA.z, iA.y + uv.y * iA.w);
          vB = vec2(iB.x + uv.x * iB.z, iB.y + uv.y * iB.w);
          vec4 mv = viewMatrix * vec4(p, 1.0);
          vDepth = -mv.z;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D uMap; uniform float uNight, uDusk; uniform vec3 uFog;
        varying vec2 vA, vB; varying float vT, vGlow, vDepth;
        void main(){
          vec4 d = texture2D(uMap, vA), n = texture2D(uMap, vB);
          vec4 c = mix(d, n, vT);
          if (c.a < 0.35) discard;
          vec3 day = d.rgb * vec3(1.04, 0.97, 0.88) * mix(1.0, 0.78, uDusk);       // warm golden-hour light on the real flowers
          vec3 night = n.rgb * (1.0 + uNight * 2.2 * vGlow);                       // the night twins glow through the moonlight grade
          vec3 col = mix(day, night, vT);
          col = mix(col, uFog, smoothstep(18.0, 230.0, vDepth) * (1.0 - uNight * 0.6));
          gl_FragColor = vec4(col, 1.0);
        }`,
    })
    const o = new THREE.Mesh(g, m)
    o.frustumCulled = false
    return o
  }, [tex, count, from, to])
  return <primitive object={mesh} />
}
