import { useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { rng } from '../world/terrain'
import { live } from '../store'
import { windJS } from './Butterflies'

/** Bees: hover from flower to flower near the viewer, wings a blur. */
function Bee({ seed }) {
  const root = useRef(), wl = useRef(), wr = useRef()
  const { camera } = useThree()
  const st = useMemo(() => ({ R: rng(seed * 7 + 3), pos: new THREE.Vector3(0, -50, 0), flower: null, timer: 0, vel: new THREE.Vector3() }), [seed])
  const tmp = useMemo(() => new THREE.Vector3(), [])
  useFrame((_, dtRaw) => {
    const dt = Math.min(dtRaw, 0.05), t = live.time, heads = live.flowerHeads
    if (!heads.length) return
    st.timer -= dt
    if (!st.flower || st.timer < 0 || st.flower && Math.hypot(st.flower.x - camera.position.x, st.flower.z - camera.position.z) > 16) {
      // next flower near the camera, in front of it
      let best = null
      for (let i = 0; i < 80; i++) {
        const h = heads[Math.floor(st.R() * heads.length)]
        const d = Math.hypot(h.x - camera.position.x, h.z - (camera.position.z - 5))
        if (d < 9) { best = h; break }
      }
      if (best) {
        if (st.pos.y < -10) st.pos.set(best.x, best.y + 1, best.z)
        st.flower = best
      }
      st.timer = 1.5 + st.R() * 3.5
    }
    if (!st.flower) return
    const [ox, oz] = windJS(st.flower.x, st.flower.z, 1, 0.16 * st.flower.s, t)
    tmp.set(st.flower.x + ox + Math.sin(t * 3 + seed) * 0.08, st.flower.y + 0.12 + Math.sin(t * 5 + seed) * 0.05, st.flower.z + oz + Math.cos(t * 2.6 + seed) * 0.08)
    tmp.sub(st.pos).multiplyScalar(2.2)
    st.vel.lerp(tmp, 1 - Math.exp(-dt * 4))
    st.pos.addScaledVector(st.vel, dt)
    root.current.position.copy(st.pos)
    root.current.position.x += Math.sin(t * 23 + seed) * 0.006
    root.current.rotation.y = Math.atan2(st.vel.x, st.vel.z)
    const f = Math.sin(t * 140 + seed) * 0.6
    wl.current.rotation.z = 0.4 + f
    wr.current.rotation.z = -0.4 - f
  })
  return (
    <group ref={root} scale={1.0}>
      <mesh scale={[0.045, 0.042, 0.07]}>
        <sphereGeometry args={[1, 12, 10]} />
        <meshStandardMaterial color="#f2b21c" roughness={0.7} />
      </mesh>
      {[-0.02, 0.025].map((z) => (
        <mesh key={z} position={[0, 0, z]} scale={[0.047, 0.044, 0.012]}>
          <sphereGeometry args={[1, 12, 8]} />
          <meshStandardMaterial color="#1c140c" roughness={0.8} />
        </mesh>
      ))}
      <mesh position={[0, 0.005, 0.075]} scale={0.03}><sphereGeometry args={[1, 10, 8]} /><meshStandardMaterial color="#1c140c" /></mesh>
      {[[wl, 1], [wr, -1]].map(([r, s]) => (
        <group key={s} ref={r} position={[0, 0.035, 0.01]}>
          <mesh position={[s * 0.045, 0, 0]} scale={[0.05, 0.004, 0.025]}>
            <sphereGeometry args={[1, 8, 6]} />
            <meshStandardMaterial color="#e8f2ff" transparent opacity={0.45} depthWrite={false} />
          </mesh>
        </group>
      ))}
    </group>
  )
}

export default function Bees({ count = 12 }) {
  return Array.from({ length: count }, (_, i) => <Bee key={i} seed={i + 1} />)
}
