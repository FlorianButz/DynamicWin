import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { heightAt, rng, PATH, distToPath } from '../world/terrain'
import { live } from '../store'

const FURS = [
  { fur: '#f4f1ea', belly: '#ffffff', ear: '#f2b8c0' }, // white
  { fur: '#b8875a', belly: '#e8d6bf', ear: '#e0a8a0' }, // light brown
  { fur: '#8e8b88', belly: '#d8d4cf', ear: '#d8a6ac' }, // grey
  { fur: '#e6d2ac', belly: '#f7eedc', ear: '#f0b8b0' }, // cream
]

/**
 * A procedurally rigged rabbit: body / head / ears / legs / tail are nested pivots animated
 * by a small behaviour state machine: sit, look around, twitch ears, sniff, hop, hide.
 */
function Rabbit({ seed, t0 }) {
  const R = useMemo(() => rng(seed * 31 + 5), [seed])
  const fur = FURS[seed % FURS.length]
  const r = useRef({})
  const ref = (k) => (o) => (r.current[k] = o)
  const st = useMemo(() => {
    const p = PATH.getPointAt(t0), tan = PATH.getTangentAt(t0)
    const side = (seed % 2 ? 1 : -1) * (1.2 + R() * 3.2)
    const x = p.x - tan.z * side, z = p.z + tan.x * side
    return {
      x, z, yaw: R() * Math.PI * 2, state: 'sit', timer: 1 + R() * 3, hops: 0, hopT: 0,
      from: new THREE.Vector2(x, z), to: new THREE.Vector2(x, z), goal: new THREE.Vector2(x, z),
      headYaw: 0, headYawT: 0, headPitch: 0, headPitchT: 0, earL: 0, earR: 0, earT: 0, sniff: 0, home: new THREE.Vector2(x, z),
      hopLen: 0.55 + R() * 0.3, pace: 0.42 + R() * 0.12, scale: 1.15 + R() * 0.3, t0,
    }
  }, [seed, t0, R])

  const pickGoal = () => {
    // sometimes slip behind a dense clump of tall flowers (away from the viewer) to hide
    if (R() < 0.3) {
      let best = null, bd = 6
      const heads = live.flowerHeads
      for (let i = 0; i < 300 && heads.length; i++) {
        const h = heads[Math.floor(R() * heads.length)]
        if (h.type !== 'sunflower' && h.type !== 'cosmos' && h.type !== 'lavender' && h.type !== 'iris') continue
        const d = Math.hypot(h.x - st.x, h.z - st.z)
        if (d < bd && d > 1) { bd = d; best = h }
      }
      if (best) {
        st.hiding = true
        st.goal.set(best.x, best.z - 0.6) // just beyond the clump, as seen from the path
        return
      }
    }
    st.hiding = false
    // otherwise hop between flowers, often out onto the open path where they are easy to see
    let gx, gz
    if (R() < 0.4) {
      const p = PATH.getPointAt(Math.min(1, Math.max(0, st.t0 + (R() - 0.5) * 0.03)))
      gx = p.x + (R() - 0.5) * 0.8; gz = p.z + (R() - 0.5) * 2
    } else {
      const a = R() * Math.PI * 2, d = 1.5 + R() * 3.5
      gx = st.home.x + Math.cos(a) * d; gz = st.home.y + Math.sin(a) * d
      if (distToPath(gx, gz) > 6) { gx = st.home.x; gz = st.home.y }
    }
    st.goal.set(gx, gz)
  }

  useFrame((_, dtRaw) => {
    const dt = Math.min(dtRaw, 0.05), t = live.time, o = r.current
    if (!o.root) return
    st.timer -= dt
    let bodyPitch = 0, lift = 0, legF = 0, legB = 0, breathe = Math.sin(t * 2.4 + seed) * 0.015

    if (st.state === 'sit' || st.state === 'look' || st.state === 'sniff' || st.state === 'hide') {
      if (st.timer < 0) {
        const roll = R()
        if (st.state === 'hide' || roll < 0.35) {
          pickGoal()
          st.state = 'turn'
        } else if (roll < 0.65) {
          st.state = 'look'
          st.headYawT = (R() - 0.5) * 1.6
          st.timer = 1.2 + R() * 1.8
        } else if (roll < 0.85) {
          st.state = 'sniff'
          st.timer = 1.5 + R() * 2
        } else {
          st.state = 'sit'
          st.timer = 1.5 + R() * 3
        }
        if (st.hiding && st.state === 'turn') {}
      }
      st.headPitchT = st.state === 'sniff' ? 0.55 : 0
      if (st.state !== 'look') st.headYawT *= 0.98
      st.sniff = st.state === 'sniff' ? Math.sin(t * 28) * 0.012 : 0
      // ears: mostly up, swivel and twitch now and then
      if (R() < dt * 0.6) st.earT = (R() - 0.5) * 0.9
      st.earT *= 0.995
    } else if (st.state === 'turn') {
      const want = Math.atan2(st.goal.x - st.x, st.goal.y - st.z)
      let d = want - st.yaw
      d = Math.atan2(Math.sin(d), Math.cos(d))
      st.yaw += d * Math.min(1, dt * 4)
      if (Math.abs(d) < 0.1) {
        st.state = 'hop'
        st.hopT = 0
        st.from.set(st.x, st.z)
        const dir = new THREE.Vector2(st.goal.x - st.x, st.goal.y - st.z)
        const L = Math.min(st.hopLen, dir.length())
        st.to.copy(st.from).add(dir.normalize().multiplyScalar(L))
      }
    } else if (st.state === 'hop') {
      st.hopT += dt / st.pace
      const k = Math.min(1, st.hopT)
      const e = k * k * (3 - 2 * k)
      st.x = THREE.MathUtils.lerp(st.from.x, st.to.x, e)
      st.z = THREE.MathUtils.lerp(st.from.y, st.to.y, e)
      lift = Math.sin(Math.PI * k) * 0.22
      bodyPitch = Math.sin(Math.PI * 2 * k) * 0.28 // push off nose-up, land nose-down
      legB = Math.sin(Math.PI * k) * 1.1
      legF = -Math.sin(Math.PI * k) * 0.7
      st.earT = -0.35 * Math.sin(Math.PI * k)
      if (k >= 1) {
        const left = Math.hypot(st.goal.x - st.x, st.goal.y - st.z)
        if (left < 0.25) {
          st.state = st.hiding ? 'hide' : 'sit'
          st.timer = st.hiding ? 4 + R() * 5 : 1.5 + R() * 3
          if (!st.hiding) st.home.set(THREE.MathUtils.lerp(st.home.x, st.x, 0.3), THREE.MathUtils.lerp(st.home.y, st.z, 0.3))
        } else {
          // short pause between hops, then the next one
          st.state = 'pause'
          st.timer = 0.08 + R() * 0.25
        }
      }
    } else if (st.state === 'pause') {
      if (st.timer < 0) st.state = 'turn'
    }

    st.headYaw += (st.headYawT - st.headYaw) * Math.min(1, dt * 3)
    st.headPitch += (st.headPitchT - st.headPitch) * Math.min(1, dt * 4)
    st.earL += (st.earT + Math.sin(t * 0.7 + seed) * 0.05 - st.earL) * Math.min(1, dt * 6)
    st.earR += (-st.earT * 0.6 + Math.sin(t * 0.9 + seed * 2) * 0.05 - st.earR) * Math.min(1, dt * 5)

    o.root.position.set(st.x, heightAt(st.x, st.z) + lift, st.z)
    o.root.rotation.y = st.yaw
    o.body.rotation.x = -bodyPitch
    o.body.scale.set(1 + breathe, 1 + breathe, 1)
    o.head.rotation.set(st.headPitch * 0.8 + (st.state === 'look' ? -0.1 : 0), st.headYaw, 0)
    o.nose.position.y = 0.0 + st.sniff
    o.earL.rotation.set(-0.25 + st.earL, 0, 0.18 + st.earL * 0.3)
    o.earR.rotation.set(-0.25 + st.earR, 0, -0.18 - st.earR * 0.3)
    o.legFL.rotation.x = legF
    o.legFR.rotation.x = legF
    o.legBL.rotation.x = legB
    o.legBR.rotation.x = legB
    o.tail.rotation.x = Math.sin(t * 6 + seed) * 0.08
  })

  const M = useMemo(() => ({
    fur: new THREE.MeshStandardMaterial({ color: fur.fur, roughness: 0.95 }),
    belly: new THREE.MeshStandardMaterial({ color: fur.belly, roughness: 0.95 }),
    ear: new THREE.MeshStandardMaterial({ color: fur.ear, roughness: 0.9 }),
    eye: new THREE.MeshStandardMaterial({ color: '#120c08', roughness: 0.15, metalness: 0.1 }),
    glint: new THREE.MeshBasicMaterial({ color: '#ffffff' }),
    nose: new THREE.MeshStandardMaterial({ color: '#e5858f', roughness: 0.5 }),
    tail: new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 1 }),
  }), [fur])
  const S = (props) => <mesh castShadow {...props}><sphereGeometry args={[1, 16, 12]} /></mesh>

  return (
    <group ref={ref('root')} scale={st.scale}>
      <group ref={ref('body')} position={[0, 0.02, 0]}>
        <S material={M.fur} position={[0, 0.17, -0.04]} scale={[0.16, 0.15, 0.21]} />
        <S material={M.belly} position={[0, 0.14, 0.04]} scale={[0.12, 0.11, 0.14]} />
        <S material={M.fur} position={[0, 0.2, 0.1]} scale={[0.12, 0.13, 0.12]} />
        {/* haunches */}
        <S material={M.fur} position={[0.09, 0.13, -0.1]} scale={[0.07, 0.1, 0.12]} />
        <S material={M.fur} position={[-0.09, 0.13, -0.1]} scale={[0.07, 0.1, 0.12]} />
        {/* back feet */}
        <group ref={ref('legBL')} position={[0.09, 0.07, -0.08]}><S material={M.fur} position={[0, -0.05, 0.05]} scale={[0.035, 0.025, 0.08]} /></group>
        <group ref={ref('legBR')} position={[-0.09, 0.07, -0.08]}><S material={M.fur} position={[0, -0.05, 0.05]} scale={[0.035, 0.025, 0.08]} /></group>
        {/* front legs */}
        <group ref={ref('legFL')} position={[0.05, 0.13, 0.14]}><S material={M.belly} position={[0, -0.06, 0.01]} scale={[0.024, 0.07, 0.026]} /></group>
        <group ref={ref('legFR')} position={[-0.05, 0.13, 0.14]}><S material={M.belly} position={[0, -0.06, 0.01]} scale={[0.024, 0.07, 0.026]} /></group>
        {/* fluffy tail */}
        <group ref={ref('tail')} position={[0, 0.2, -0.24]}>
          <S material={M.tail} scale={0.055} />
          <S material={M.tail} position={[0.02, 0.015, -0.015]} scale={0.035} />
          <S material={M.tail} position={[-0.02, 0.01, -0.01]} scale={0.035} />
        </group>
        {/* head */}
        <group ref={ref('head')} position={[0, 0.3, 0.16]}>
          <S material={M.fur} scale={[0.1, 0.095, 0.11]} />
          <S material={M.belly} position={[0.035, -0.035, 0.07]} scale={[0.045, 0.04, 0.045]} />
          <S material={M.belly} position={[-0.035, -0.035, 0.07]} scale={[0.045, 0.04, 0.045]} />
          <group ref={ref('nose')}>
            <S material={M.nose} position={[0, -0.012, 0.106]} scale={[0.016, 0.011, 0.01]} />
          </group>
          {[1, -1].map((s) => (
            <group key={s} position={[s * 0.062, 0.022, 0.06]}>
              <S material={M.eye} scale={0.022} />
              <mesh position={[s * 0.004, 0.009, 0.016]} material={M.glint}><sphereGeometry args={[0.005, 6, 4]} /></mesh>
            </group>
          ))}
          {/* ears pivot at the skull */}
          <group ref={ref('earL')} position={[0.035, 0.07, -0.02]}>
            <S material={M.fur} position={[0, 0.1, 0]} scale={[0.03, 0.11, 0.016]} />
            <S material={M.ear} position={[0, 0.1, 0.009]} scale={[0.018, 0.085, 0.008]} />
          </group>
          <group ref={ref('earR')} position={[-0.035, 0.07, -0.02]}>
            <S material={M.fur} position={[0, 0.1, 0]} scale={[0.03, 0.11, 0.016]} />
            <S material={M.ear} position={[0, 0.1, 0.009]} scale={[0.018, 0.085, 0.008]} />
          </group>
        </group>
      </group>
    </group>
  )
}

export default function Rabbits({ count = 9 }) {
  return Array.from({ length: count }, (_, i) => <Rabbit key={i} seed={i + 1} t0={0.04 + (i / count) * 0.9} />)
}
