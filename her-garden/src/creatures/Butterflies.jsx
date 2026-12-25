import { useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { heightAt, rng, PATH } from '../world/terrain'
import { live } from '../store'

// CPU copy of the GPU wind (shaders/wind.js) so a landed butterfly rides its swaying flower
export function windJS(x, z, k, flex, t) {
  const g = 0.6 + 0.4 * Math.sin(t * 0.21 + x * 0.013) + 0.55 * Math.pow(0.5 + 0.5 * Math.sin(t * 0.37 - x * 0.05 - z * 0.035), 6)
  const w = Math.sin(t * 1.3 + x * 0.35 + z * 0.21) * 0.6 + Math.sin(t * 2.3 + x * 0.9 - z * 0.6) * 0.25 + Math.sin(t * 0.7 - z * 0.12) * 0.5
  const s = Math.sin(t * 1.9 + x * 1.7) * 0.18
  const m = (w * 0.55 + 0.45) * g
  return [(0.85 * m - 0.3 * s) * flex * k * k, (0.35 * m + 0.8 * s) * flex * k * k]
}

const PATTERNS = [
  { base: '#f7d21e', edge: '#7a5a08', spots: '#fff6b0', vein: '#a07a10' }, // yellow
  { base: '#f28a1c', edge: '#1a1208', spots: '#ffffff', vein: '#2a1a08' }, // orange
  { base: '#3f8cf0', edge: '#0d1a3a', spots: '#bfe0ff', vein: '#173a7a' }, // blue
  { base: '#f6f2ea', edge: '#3a3a3a', spots: '#222222', vein: '#9a9a9a' }, // white
  { base: '#f58cc0', edge: '#5a1a3a', spots: '#ffe0f0', vein: '#8a2a5a' }, // pink
  { base: '#a86ae0', edge: '#2a1040', spots: '#f0d8ff', vein: '#4a2a7a' }, // violet
]

function wingTexture(p) {
  const c = document.createElement('canvas')
  c.width = c.height = 128
  const g = c.getContext('2d')
  // one wing (pair of lobes) drawn on the right side; the body edge is x = 0
  const shape = new Path2D()
  shape.moveTo(4, 64)
  shape.bezierCurveTo(30, 0, 120, -6, 122, 30)
  shape.bezierCurveTo(124, 52, 80, 62, 70, 66)
  shape.bezierCurveTo(108, 78, 104, 122, 70, 124)
  shape.bezierCurveTo(40, 126, 18, 92, 4, 66)
  shape.closePath()
  g.save()
  g.clip(shape)
  const grd = g.createRadialGradient(10, 64, 4, 10, 64, 130)
  grd.addColorStop(0, p.vein)
  grd.addColorStop(0.25, p.base)
  grd.addColorStop(0.8, p.base)
  grd.addColorStop(1, p.edge)
  g.fillStyle = grd
  g.fillRect(0, 0, 128, 128)
  g.strokeStyle = p.vein
  g.lineWidth = 2
  for (let i = 0; i < 7; i++) {
    g.beginPath()
    g.moveTo(6, 64)
    const a = -1.2 + i * 0.4
    g.quadraticCurveTo(50 + Math.cos(a) * 20, 64 + Math.sin(a) * 30, 6 + Math.cos(a) * 120, 64 + Math.sin(a) * 70)
    g.stroke()
  }
  g.lineWidth = 9
  g.strokeStyle = p.edge
  g.stroke(shape)
  g.fillStyle = p.spots
  for (const [x, y, r] of [[104, 26, 5], [92, 16, 4], [112, 40, 4], [80, 108, 5], [94, 98, 3]]) {
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill()
  }
  g.restore()
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}

function Butterfly({ seed, home }) {
  const root = useRef(), lw = useRef(), rw = useRef(), body = useRef()
  const p = PATTERNS[seed % PATTERNS.length]
  const tex = useMemo(() => wingTexture(p), [p])
  const wingGeo = useMemo(() => {
    const g = new THREE.PlaneGeometry(1, 1)
    g.translate(0.5, 0, 0) // hinge at the body
    g.rotateX(Math.PI / 2) // forewing toward the head (+z)
    return g
  }, [])
  const st = useMemo(() => {
    const R = rng(seed * 13 + 1)
    const start = PATH.getPointAt(home)
    return {
      R, state: 'fly', timer: 4 + R() * 8, pos: new THREE.Vector3(start.x + (R() - 0.5) * 10, heightAt(start.x, start.z) + 1.5, start.z + (R() - 0.5) * 10),
      vel: new THREE.Vector3(R() - 0.5, 0, R() - 0.5), target: new THREE.Vector3(), flower: null, phase: R() * 10,
      speed: 0.7 + R() * 0.6, freq: 8 + R() * 5, size: 0.11 + R() * 0.06, home,
    }
  }, [seed, home])
  const { camera } = useThree()
  const tmp = useMemo(() => new THREE.Vector3(), [])

  const newWander = () => {
    // wander near the viewer's stretch of the valley so they're seen
    const c = camera.position
    if (st.R() < 0.18) {
      // a pass close in front of the lens
      const fwd = tmp.set(0, 0, -1).applyQuaternion(camera.quaternion)
      st.target.set(c.x + fwd.x * 1.4 + (st.R() - 0.5) * 0.8, c.y + (st.R() - 0.5) * 0.3, c.z + fwd.z * 1.4 + (st.R() - 0.5) * 0.8)
      return
    }
    const a = st.R() * Math.PI * 2, d = 2 + st.R() * 10
    const x = c.x + Math.cos(a) * d, z = c.z - 3 + Math.sin(a) * d
    st.target.set(x, heightAt(x, z) + 0.7 + st.R() * 1.1, z)
  }

  useFrame((_, dtRaw) => {
    const dt = Math.min(dtRaw, 0.05), t = live.time
    st.timer -= dt
    if (st.state === 'fly' || st.state === 'approach') {
      // butterflies left far behind re-enter from just ahead of the viewer, out of sight
      if (Math.hypot(st.pos.x - camera.position.x, st.pos.z - camera.position.z) > 22) {
        const fwd = tmp.set(0, 0, -1).applyQuaternion(camera.quaternion).setY(0).normalize()
        const a = (st.R() - 0.5) * 1.6, d = 8 + st.R() * 10
        const x = camera.position.x + (fwd.x * Math.cos(a) - fwd.z * Math.sin(a)) * d
        const z = camera.position.z + (fwd.z * Math.cos(a) + fwd.x * Math.sin(a)) * d
        st.pos.set(x, heightAt(x, z) + 0.8 + st.R() * 0.9, z)
        st.state = 'fly'
        newWander()
      }
      if (st.state === 'fly' && (st.target.lengthSq() === 0 || st.pos.distanceTo(st.target) < 0.6)) newWander()
      if (st.state === 'fly' && st.timer < 0) {
        // look for a flower to land on
        const heads = live.flowerHeads
        let best = null, bd = 9
        for (let i = 0; i < 160 && heads.length; i++) {
          const h = heads[Math.floor(st.R() * heads.length)]
          const d = Math.hypot(h.x - st.pos.x, h.z - st.pos.z)
          if (d < bd && h.type !== 'lavender') { bd = d; best = h }
        }
        if (best) { st.flower = best; st.state = 'approach' } else st.timer = 3
      }
      if (st.state === 'approach') {
        const [ox, oz] = windJS(st.flower.x, st.flower.z, 1, 0.16 * st.flower.s, t)
        st.target.set(st.flower.x + ox, st.flower.y + 0.03, st.flower.z + oz)
        if (st.pos.distanceTo(st.target) < 0.06) { st.state = 'land'; st.timer = 3 + st.R() * 5 }
      }
      // steer smoothly toward the target, with a fluttery wobble
      tmp.copy(st.target).sub(st.pos)
      const dist = tmp.length()
      const want = st.state === 'approach' ? Math.min(st.speed, dist * 1.6 + 0.15) : st.speed
      tmp.normalize().multiplyScalar(want)
      tmp.x += Math.sin(t * 2.3 + st.phase) * 0.35
      tmp.y += Math.sin(t * 3.1 + st.phase * 2) * 0.3
      tmp.z += Math.cos(t * 1.9 + st.phase) * 0.35
      st.vel.lerp(tmp, 1 - Math.exp(-dt * 2.5))
      st.pos.addScaledVector(st.vel, dt)
      const g = heightAt(st.pos.x, st.pos.z) + 0.45
      if (st.pos.y < g && st.state !== 'approach') st.pos.y += (g - st.pos.y) * 0.2
      st.phase += dt * st.freq
      root.current.position.copy(st.pos)
      root.current.position.y += Math.sin(st.phase) * 0.03 // body bobs with each wingbeat
      const yaw = Math.atan2(st.vel.x, st.vel.z)
      root.current.rotation.set(-st.vel.y * 0.25, yaw, 0, 'YXZ')
      lw.current.rotation.z = 0.25 + 1.05 * (0.5 + 0.5 * Math.sin(st.phase))
    } else {
      // resting on a petal: wings open and close slowly; rides the flower in the breeze
      const [ox, oz] = windJS(st.flower.x, st.flower.z, 1, 0.16 * st.flower.s, t)
      root.current.position.set(st.flower.x + ox, st.flower.y + 0.03, st.flower.z + oz)
      root.current.rotation.x = 0
      root.current.rotation.y += dt * 0.05
      const slow = 0.5 + 0.5 * Math.sin(t * 1.6 + st.phase)
      lw.current.rotation.z = 0.2 + 1.2 * slow
      if (st.timer < 0) {
        st.state = 'fly'
        st.timer = 6 + st.R() * 10
        st.pos.copy(root.current.position)
        st.vel.set(st.R() - 0.5, 1.2, st.R() - 0.5)
        newWander()
      }
    }
    rw.current.rotation.z = -lw.current.rotation.z
  })

  const mat = useMemo(() => new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: '#ffffff', emissiveIntensity: 0.45, transparent: true, alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.6 }), [tex])
  return (
    <group ref={root} scale={st.size * 1.15}>
      <group ref={lw}><mesh geometry={wingGeo} material={mat} scale={[0.5, 1, 0.5]} castShadow /></group>
      <group ref={rw}><mesh geometry={wingGeo} material={mat} scale={[-0.5, 1, 0.5]} castShadow /></group>
      <mesh ref={body} rotation-x={Math.PI / 2}>
        <capsuleGeometry args={[0.035, 0.32, 4, 8]} />
        <meshStandardMaterial color="#2a2018" roughness={0.8} />
      </mesh>
      {[-1, 1].map((s) => (
        <mesh key={s} position={[s * 0.03, 0.05, 0.2]} rotation={[-0.9, 0, s * 0.35]}>
          <cylinderGeometry args={[0.004, 0.004, 0.22, 3]} />
          <meshBasicMaterial color="#1a1410" />
        </mesh>
      ))}
    </group>
  )
}

export default function Butterflies({ count = 22 }) {
  return Array.from({ length: count }, (_, i) => <Butterfly key={i} seed={i + 1} home={(i + 0.5) / count} />)
}
