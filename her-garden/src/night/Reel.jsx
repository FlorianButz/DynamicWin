import { useEffect, useMemo } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { PATH, heightAt } from '../world/terrain'
import { SUN, FOG } from '../world/Landscape'
import { tod, todAt, reel, sm, MOON, DUR, CODE, SCENE_H } from './tod'
import { updateEditor } from './CodeEditor'
import '@fontsource/cormorant-garamond/500-italic.css'
import '@fontsource/cormorant-garamond/600.css'
import '@fontsource/manrope/500.css'
import '@fontsource/manrope/600.css'
import '@fontsource/great-vibes/400.css'

const SUN_DAY = SUN.clone(), SUN_SET = new THREE.Vector3(-0.56, -0.05, -0.83).normalize()
const FOG_DAY = FOG.color.clone(), FOG_DUSK = new THREE.Color('#e0957f'), FOG_NIGHT = new THREE.Color('#7a7f96')
export { DUR }

/** sets the sun, fog and the time-of-day uniforms for a given moment */
export function applyTime(t, scene) {
  const { dusk, night, bloom } = todAt(t)
  tod.uDusk.value = dusk; tod.uNight.value = night; tod.uBloomT.value = bloom
  SUN.copy(SUN_DAY).lerp(SUN_SET, sm(4, 11, t)).lerp(MOON, night).normalize()
  FOG.color.copy(FOG_DAY).lerp(FOG_DUSK, dusk).lerp(FOG_NIGHT, night)
  if (scene?.fog) scene.fog.color.copy(FOG.color)
}

// ---------- the camera move, as a pure function of time ----------
const P0 = 0.19, P1 = 0.282, STOP = 16.5
const _a = new THREE.Vector3(), _b = new THREE.Vector3()
const ease = (x) => x * x * (3 - 2 * x)
/** the plain walk: position, look target and flat forward direction at time t */
export function walkPose(t, pos, look, fwd = new THREE.Vector3()) {
  const u = Math.min(t / STOP, 1)
  const p = P0 + (P1 - P0) * (u * (2 - u))                      // walk, easing to a stop
  const a = PATH.getPointAt(p, _a)
  const dir = PATH.getPointAt(Math.min(p + 0.03, 1), _b).sub(a).setY(0).normalize()
  const yaw = -0.12 + 0.3 * sm(10.5, 16, t)                     // drift from the sunset (left) toward the moon (right)
  fwd.set(dir.x * Math.cos(yaw) - dir.z * Math.sin(yaw), 0, dir.x * Math.sin(yaw) + dir.z * Math.cos(yaw))
  const eye = heightAt(a.x, a.z) + 0.85 + Math.sin(t * 0.8) * 0.02
  const tilt = -0.3 + 0.75 * sm(14, 17.5, t)                    // at the end the view lifts to the sky where the fireflies write
  pos.set(a.x, eye, a.z)
  look.set(a.x + fwd.x * 6, eye + tilt, a.z + fwd.z * 6)
  return fwd
}
// two orbit moves: the camera arcs around a bouquet in daylight, and back the other way around a glowing one at night
export const ARCS = [{ t0: 4.4, t1: 9.8, amp: 0.85, at: 7.1 }, { t0: 10.4, t1: 15.2, amp: -0.9, at: 12.8 }]
const ARC_R = 3.0
export function arcCentre(arc, out = new THREE.Vector3()) {
  const p = new THREE.Vector3(), l = new THREE.Vector3(), f = walkPose(arc.at, p, l)
  return out.copy(p).addScaledVector(f, ARC_R).setY(heightAt(p.x + f.x * ARC_R, p.z + f.z * ARC_R))
}
const _c = new THREE.Vector3(), _r = new THREE.Vector3()
/** fills pos and look for reel time t; also returns the flat forward direction in fwd */
export function camPose(t, pos, look, fwd = new THREE.Vector3()) {
  walkPose(t, pos, look, fwd)
  const a = _a.copy(pos)
  for (const arc of ARCS) {
    const w = ease(sm(arc.t0, arc.t0 + 2.2, t) * (1 - sm(arc.t1 - 2.2, arc.t1, t)))
    if (w <= 0) continue
    if (!arc.C) {   // the bouquet stands where the walk is looking at the middle of the move
      arc.C = arcCentre(arc)
      const p0 = new THREE.Vector3(), l0 = new THREE.Vector3(); walkPose(arc.at, p0, l0)
      arc.r0 = p0.sub(arc.C).setY(0)
    }
    // swing around the bouquet: the angle swells and settles back, then the walk takes over again
    const ang = arc.amp * (2 * (t - arc.t0) / (arc.t1 - arc.t0) - 1)      // sweeps from -amp to +amp: almost a quarter-circle each way
    const c = Math.cos(ang), s = Math.sin(ang), r = arc.r0
    const ox = arc.C.x + r.x * c - r.z * s, oz = arc.C.z + r.x * s + r.z * c
    pos.set(pos.x + (ox - pos.x) * w, pos.y + 0.12 * w, pos.z + (oz - pos.z) * w)
    look.lerp(_c.set(arc.C.x, arc.C.y + 0.55, arc.C.z), w)
  }
  // opening: start high above the valley and spiral down into the flowers
  const e = ease(sm(0, 4.6, t))
  if (e < 1) {
    const k = 1 - e, th = 1.35 * k * k
    const bx = -fwd.x * 30 * k, bz = -fwd.z * 30 * k, c = Math.cos(th), s = Math.sin(th)
    pos.set(a.x + bx * c - bz * s, pos.y + 19 * k * (2 - k) * 0.5 + 9.5 * k * k, a.z + bx * s + bz * c)
    const hl = _b.set(a.x + fwd.x * 70, a.y - 9, a.z + fwd.z * 70)
    look.lerpVectors(hl, look, ease(e))
  }
  return fwd
}

/** reel mode: the page is driven frame by frame through window.setTime(t) */
export function ReelDriver() {
  const { advance, scene, camera } = useThree()
  useEffect(() => {
    // the moon sits up and to the right of where the camera ends up looking, and climbs as night falls
    const fw = camPose(DUR, new THREE.Vector3(), new THREE.Vector3())
    const yaw = 0.2
    const fx = fw.x * Math.cos(yaw) - fw.z * Math.sin(yaw), fz = fw.x * Math.sin(yaw) + fw.z * Math.cos(yaw)
    window.setTime = (t) => {
      const el = 0.05 + (CODE ? 0.3 : 0.44) * sm(10, 17, t)
      MOON.set(fx * Math.cos(el), Math.sin(el), fz * Math.cos(el)).normalize()
      reel.t = t; applyTime(t, scene); advance(t)
    }
    window.__moon = MOON; window.__cam = camera
    window.reelReady = true
    // in the browser the reel plays by itself and loops; ?render hands the clock to the exporter (render.py)
    let raf = 0
    if (!new URLSearchParams(window.location.search).has('render')) {
      const start = performance.now()
      const loop = () => { window.setTime(((performance.now() - start) / 1000) % DUR); raf = requestAnimationFrame(loop) }
      raf = requestAnimationFrame(loop)
    }
    return () => { cancelAnimationFrame(raf); delete window.setTime }
  }, [advance, scene, camera])
  return null
}

export function ReelCamera() {
  const { camera } = useThree()
  const v = useMemo(() => ({ p: new THREE.Vector3(), l: new THREE.Vector3() }), [])
  useFrame(() => {
    camPose(reel.t, v.p, v.l)
    camera.position.copy(v.p)
    camera.lookAt(v.l)
  })
  return null
}

/** titles for the reel (DOM, over the canvas) */
export function ReelOverlay() {
  const sh = '0 2px 22px rgba(60,20,0,.45), 0 1px 3px rgba(0,0,0,.25)'
  return (
    <div id="reel-ov" style={{ position: 'fixed', left: 0, right: 0, top: 0, height: CODE ? SCENE_H : '100%', overflow: 'hidden', pointerEvents: 'none', color: '#fff', textAlign: 'center' }}>
      <div id="r-clock" style={{ position: 'absolute', top: 60, left: 0, right: 0, font: '600 15px Manrope', letterSpacing: 5, opacity: 0, textShadow: '0 1px 8px rgba(0,0,0,.4)' }} />
      <div id="r-shade" style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 520, background: 'linear-gradient(rgba(45,18,4,.42), rgba(45,18,4,.18) 55%, transparent)', opacity: 0 }} />
      <div id="r-title" style={{ position: 'absolute', top: 150, left: 40, right: 40, textShadow: sh, opacity: 0 }}>
        <div style={{ font: '600 15px Manrope', letterSpacing: 6, opacity: 0.9, marginBottom: 14 }}>POV</div>
        <div style={{ font: '600 50px/1.02 "Cormorant Garamond"' }}>she loves flowers…</div>
        <div style={{ font: 'italic 500 31px/1.15 "Cormorant Garamond"', marginTop: 12 }}>so I coded her a garden<br />that never wilts</div>
      </div>
      <div id="r-wm" style={{ position: 'absolute', bottom: CODE ? 22 : 300, left: 0, right: 0, font: '600 17px Manrope', letterSpacing: 1.5, color: 'rgba(255,255,255,.62)', textShadow: '0 1px 6px rgba(0,0,0,.35)' }}>@arpita_techai</div>
    </div>
  )
}
export function updateOverlay(t) {
  const $ = (id) => document.getElementById(id)
  updateEditor(t)
  if (!$('r-clock')) return
  const mins = 17 * 60 + 40 + Math.round(sm(0, DUR, t) * 230)          // 17:40 -> 21:30
  $('r-clock').textContent = `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}  ${t < 10 ? '☀' : '☾'}`
  $('r-clock').style.opacity = sm(5, 6, t) * 0.85 * (1 - sm(15.5, 16.5, t))
  $('r-title').style.opacity = $('r-shade').style.opacity = sm(0.05, 0.45, t) * (1 - sm(5.2, 6.0, t))
}
