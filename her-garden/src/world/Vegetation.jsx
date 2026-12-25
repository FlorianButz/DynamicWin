import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { heightAt, rng, PATH, POND } from './terrain'

const colorize = (g, color, vary, R) => {
  const n = g.attributes.position.count, c = new Float32Array(n * 3), base = new THREE.Color(color)
  for (let i = 0; i < n; i++) {
    const k = 0.85 + (R() - 0.5) * vary + g.attributes.position.getY(i) * 0.04
    c.set([base.r * k, base.g * k, base.b * k], i * 3)
  }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3))
  return g
}

/** positions beside the path, alternating sides, plus a few on the hills */
function besidePath(count, minOff, maxOff, seed, t0 = 0.02, t1 = 0.98) {
  const R = rng(seed), out = []
  for (let i = 0; i < count; i++) {
    const t = t0 + (t1 - t0) * ((i + R() * 0.8) / count)
    const p = PATH.getPointAt(t), tan = PATH.getTangentAt(t)
    const side = (i % 2 ? 1 : -1) * (minOff + R() * (maxOff - minOff))
    const x = p.x - tan.z * side, z = p.z + tan.x * side
    if (Math.hypot(x - POND.x, z - POND.z) < POND.r * 1.6) continue
    out.push({ x, z, y: heightAt(x, z), r: R(), s: R() })
  }
  return out
}

export const BUSH_SPOTS = besidePath(34, 4.5, 11, 91)

/* ---------------------------------------------------------------- trees */
const TREE_GREENS = ['#3f8a35', '#4f9a3a', '#2f7a3a', '#5aa346']
const BLOSSOM = ['#f6b5cc', '#fbd3e0', '#ffffff', '#f2a0c0']

function makeTree(seed) {
  const R = rng(seed)
  const blossom = R() < 0.35
  const h = 4.5 + R() * 3
  const trunkParts = []
  const t = new THREE.CylinderGeometry(0.14, 0.3, h * 0.6, 8, 4)
  t.translate(0, h * 0.3, 0)
  trunkParts.push(colorize(t, '#6b4a33', 0.2, R))
  for (let i = 0; i < 4; i++) {
    const b = new THREE.CylinderGeometry(0.05, 0.11, h * 0.4, 6)
    b.translate(0, h * 0.2, 0)
    b.rotateZ(0.6 + R() * 0.3)
    b.rotateY((i / 4) * Math.PI * 2 + R())
    b.translate(0, h * 0.45, 0)
    trunkParts.push(colorize(b, '#6b4a33', 0.2, R))
  }
  const canopy = []
  const n = 9 + Math.floor(R() * 5)
  for (let i = 0; i < n; i++) {
    const r = 0.9 + R() * 1.1
    const g = new THREE.IcosahedronGeometry(r, 2)
    const a = R() * Math.PI * 2, d = R() * 1.6
    g.translate(Math.cos(a) * d, h * 0.62 + R() * 1.8 + (1 - d / 1.6) * 0.8, Math.sin(a) * d)
    const pal = blossom ? BLOSSOM : TREE_GREENS
    canopy.push(colorize(g, pal[Math.floor(R() * pal.length)], 0.22, R))
  }
  return { trunk: mergeGeometries(trunkParts), canopy: mergeGeometries(canopy), blossom }
}

export function Trees() {
  const trees = useMemo(() => {
    const spots = [...besidePath(18, 13, 24, 5), ...besidePath(10, 28, 50, 6)]
    return spots.map((s, i) => ({ ...s, ...makeTree(100 + i), scale: 0.85 + s.s * 0.5 }))
  }, [])
  const canopyRefs = useRef([])
  useFrame(({ clock }) => {
    const t = clock.elapsedTime
    canopyRefs.current.forEach((m, i) => {
      if (!m) return
      // branches move subtly, slower and smaller than flowers
      m.rotation.z = Math.sin(t * 0.6 + i) * 0.018 + Math.sin(t * 1.3 + i * 2) * 0.006
      m.rotation.x = Math.sin(t * 0.45 + i * 1.7) * 0.014
    })
  })
  const mat = useMemo(() => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, flatShading: false }), [])
  return trees.map((t, i) => (
    <group key={i} position={[t.x, t.y - 0.1, t.z]} rotation-y={t.r * 6.28} scale={t.scale}>
      <mesh geometry={t.trunk} material={mat} castShadow receiveShadow />
      <mesh ref={(r) => (canopyRefs.current[i] = r)} geometry={t.canopy} material={mat} castShadow receiveShadow />
    </group>
  ))
}

/* ---------------------------------------------------------------- bushes (rabbits hide behind these) */
export function Bushes() {
  const geo = useMemo(() => {
    const R = rng(44), parts = []
    BUSH_SPOTS.forEach((b) => {
      const n = 5 + Math.floor(R() * 4), s = 0.7 + b.s * 0.7
      for (let i = 0; i < n; i++) {
        const g = new THREE.IcosahedronGeometry((0.45 + R() * 0.4) * s, 1)
        g.scale(1, 0.8, 1)
        g.translate(b.x + (R() - 0.5) * 1.2 * s, b.y + 0.35 * s + R() * 0.4 * s, b.z + (R() - 0.5) * 1.2 * s)
        parts.push(colorize(g, R() < 0.5 ? '#2f7a2e' : '#3d8a34', 0.25, R))
      }
      // a few blossoms dotted on top
      for (let i = 0; i < 8; i++) {
        const g = new THREE.IcosahedronGeometry(0.06 * s, 0)
        g.translate(b.x + (R() - 0.5) * 1.3 * s, b.y + 0.7 * s + R() * 0.35 * s, b.z + (R() - 0.5) * 1.3 * s)
        parts.push(colorize(g, ['#ffffff', '#ffd3e4', '#ffe14a'][i % 3], 0.1, R))
      }
    })
    return mergeGeometries(parts)
  }, [])
  return (
    <mesh geometry={geo} castShadow receiveShadow>
      <meshStandardMaterial vertexColors roughness={0.85} />
    </mesh>
  )
}
