import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import gsap from 'gsap'
import { PATH, heightAt } from '../world/terrain'
import { useValley, live } from '../store'
import { windUniforms } from '../shaders/wind'
import { SPECIES } from '../flowers/geometry'

const damp = THREE.MathUtils.damp

/**
 * Cinematic camera:
 *  - intro: a wide view over the garden glides down to flower-head height
 *  - scroll / arrow keys / touch: wander deeper into the garden
 *  - the view leans gently toward the cursor
 *  - drag: look around   - mouse move: flowers bend away from the cursor
 *  - click a flower: fly in to explore it; click empty space, scroll, Esc or the button to return
 *  - idle: a very slow drift
 */
export default function CameraDirector() {
  const { camera, gl, size } = useThree()
  const focus = useValley((s) => s.focus)
  const s = useMemo(() => ({
    p: 0, pT: 0, intro: 0, yaw: 0, pitch: 0, yawT: 0, pitchT: 0, f: 0,
    lastInput: 0, drag: null, moved: 0, pointerT: 0, cx: 0, cy: 0, cxS: 0, cyS: 0,
    pos: new THREE.Vector3(), look: new THREE.Vector3(), focusPos: new THREE.Vector3(), focusLook: new THREE.Vector3(),
  }), [])
  const tmp = useMemo(() => ({ a: new THREE.Vector3(), b: new THREE.Vector3(), ray: new THREE.Raycaster(), ndc: new THREE.Vector2(), q: new THREE.Vector3() }), [])
  const fTween = useRef()

  // intro flight
  useEffect(() => {
    const q = new URLSearchParams(window.location.search)
    if (q.has('p')) { s.intro = 1; s.p = s.pT = Number(q.get('p')); useValley.getState().set({ started: true }); return }
    const tw = gsap.to(s, { intro: 1, duration: 8, ease: 'power2.inOut', delay: 0.5, onComplete: () => useValley.getState().set({ started: true }) })
    return () => tw.kill()
  }, [])

  // focus in / out on a flower
  useEffect(() => {
    fTween.current?.kill()
    if (focus) {
      const h = focus.position
      const dir = tmp.a.set(camera.position.x - h.x, 0, camera.position.z - h.z).normalize()
      s.focusLook.set(h.x, h.y + 0.02, h.z)
      s.focusPos.set(h.x + dir.x * 0.75, h.y + 0.3, h.z + dir.z * 0.75)
      fTween.current = gsap.to(s, { f: 1, duration: 1.8, ease: 'power3.inOut' })
    } else {
      fTween.current = gsap.to(s, { f: 0, duration: 1.6, ease: 'power3.inOut' })
    }
  }, [focus])

  // input
  useEffect(() => {
    const el = gl.domElement
    const leaveFocus = () => useValley.getState().focus && useValley.getState().set({ focus: null })
    const onWheel = (e) => {
      e.preventDefault()
      if (s.intro < 0.98) return
      leaveFocus()
      s.pT = THREE.MathUtils.clamp(s.pT + e.deltaY * 0.00014, 0, 1)
      s.lastInput = live.time
    }
    const pointerToRay = (e) => {
      const r = el.getBoundingClientRect()
      tmp.ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1)
      tmp.ray.setFromCamera(tmp.ndc, camera)
      return tmp.ray.ray
    }
    const groundHit = (ray) => {
      // march the height field
      let prev = 0
      for (let t = 0.5; t < 90; t += t < 10 ? 0.15 : 0.6) {
        ray.at(t, tmp.q)
        if (tmp.q.y < heightAt(tmp.q.x, tmp.q.z) + 0.35) {
          ray.at((t + prev) / 2, tmp.q)
          return tmp.q
        }
        prev = t
      }
      return null
    }
    const onDown = (e) => {
      s.drag = { x: e.clientX, y: e.clientY, yaw: s.yawT, pitch: s.pitchT }
      s.moved = 0
      el.setPointerCapture?.(e.pointerId)
    }
    const onMove = (e) => {
      if (s.drag) {
        const dx = e.clientX - s.drag.x, dy = e.clientY - s.drag.y
        s.moved = Math.max(s.moved, Math.hypot(dx, dy))
        s.yawT = s.drag.yaw - dx * 0.004
        s.pitchT = THREE.MathUtils.clamp(s.drag.pitch - dy * 0.003, -0.5, 0.45)
        s.lastInput = live.time
        el.style.cursor = 'grabbing'
        return
      }
      const rr = el.getBoundingClientRect()
      s.cx = ((e.clientX - rr.left) / rr.width) * 2 - 1
      s.cy = -(((e.clientY - rr.top) / rr.height) * 2 - 1)
      const hit = groundHit(pointerToRay(e))
      if (hit) {
        windUniforms.uPointer.value.copy(hit)
        s.pointerT = live.time
      }
      el.style.cursor = nearestFlower(pointerToRay(e)) ? 'pointer' : 'grab'
    }
    const onUp = (e) => {
      const wasClick = s.drag && s.moved < 6
      s.drag = null
      el.style.cursor = 'grab'
      if (!wasClick || s.intro < 0.98) return
      const h = nearestFlower(pointerToRay(e))
      if (h) {
        const sp = SPECIES[h.type]
        useValley.getState().set({ focus: { name: sp.name, latin: sp.latin, position: { x: h.x, y: h.y, z: h.z }, id: Math.random() } })
      } else leaveFocus()
    }
    const onKey = (e) => {
      if (e.key === 'Escape') leaveFocus()
      if (s.intro < 0.98) return
      if (e.key === 'ArrowDown' || e.key === 'ArrowRight' || e.key === 'PageDown') { s.pT = Math.min(1, s.pT + 0.04); leaveFocus() }
      if (e.key === 'ArrowUp' || e.key === 'ArrowLeft' || e.key === 'PageUp') { s.pT = Math.max(0, s.pT - 0.04); leaveFocus() }
      s.lastInput = live.time
    }
    let touchY = null
    const onTouchStart = (e) => { touchY = e.touches[0].clientY }
    const onTouchMove = (e) => {
      if (touchY === null || e.touches.length !== 2) return
      s.pT = THREE.MathUtils.clamp(s.pT + (touchY - e.touches[0].clientY) * 0.0009, 0, 1)
      touchY = e.touches[0].clientY
    }
    const nearestFlower = (ray) => {
      let best = null, bd = 1e9
      for (const h of live.flowerHeads) {
        tmp.b.set(h.x - camera.position.x, h.y - camera.position.y, h.z - camera.position.z)
        const along = tmp.b.dot(ray.direction)
        if (along < 0.3 || along > 22) continue
        const perp = Math.sqrt(Math.max(0, tmp.b.lengthSq() - along * along))
        const tol = 0.06 + 0.1 * h.s + along * 0.004
        if (perp < tol && along < bd) { bd = along; best = h }
      }
      return best
    }
    el.style.cursor = 'grab'
    el.addEventListener('wheel', onWheel, { passive: false })
    el.addEventListener('pointerdown', onDown)
    el.addEventListener('pointermove', onMove)
    el.addEventListener('pointerup', onUp)
    el.addEventListener('touchstart', onTouchStart, { passive: true })
    el.addEventListener('touchmove', onTouchMove, { passive: true })
    window.addEventListener('keydown', onKey)
    return () => {
      el.removeEventListener('wheel', onWheel)
      el.removeEventListener('pointerdown', onDown)
      el.removeEventListener('pointermove', onMove)
      el.removeEventListener('pointerup', onUp)
      el.removeEventListener('touchstart', onTouchStart)
      el.removeEventListener('touchmove', onTouchMove)
      window.removeEventListener('keydown', onKey)
    }
  }, [camera, gl])

  useFrame((_, dtRaw) => {
    const dt = Math.min(dtRaw, 0.05), t = live.time
    // idle: let the look relax back and drift very slowly forward and around
    const idle = t - s.lastInput
    if (!s.drag && idle > 5) {
      s.yawT = damp(s.yawT, Math.sin(t * 0.05) * 0.35, 0.4, dt)
      s.pitchT = damp(s.pitchT, -0.04 + Math.sin(t * 0.07) * 0.03, 0.4, dt)
      if (s.intro >= 1 && !useValley.getState().focus) s.pT = Math.min(1, s.pT + dt * 0.0016)
    }
    s.p = damp(s.p, s.pT, 1.6, dt)
    // the view follows the cursor slightly, on top of any drag-look
    s.cxS = damp(s.cxS, s.cx, 2, dt)
    s.cyS = damp(s.cyS, s.cy, 2, dt)
    s.yaw = damp(s.yaw, s.yawT - s.cxS * 0.22, 5, dt)
    s.pitch = damp(s.pitch, s.pitchT + s.cyS * 0.1, 5, dt)
    windUniforms.uPointerOn.value = damp(windUniforms.uPointerOn.value, t - s.pointerT < 1.5 ? 1 : 0, 3, dt)

    // path pose
    const p = Math.min(s.p, 0.995)
    const a = PATH.getPointAt(p, tmp.a)
    a.y = heightAt(a.x, a.z) + 0.88 + Math.sin(t * 0.6) * 0.025 // flower-head height
    const ahead = PATH.getPointAt(Math.min(p + 0.035, 1), tmp.b)
    const dir = ahead.sub(a).setY(0).normalize()
    // drag-look: turn the forward direction
    const cy = Math.cos(s.yaw), sy = Math.sin(s.yaw)
    const fx = dir.x * cy - dir.z * sy, fz = dir.x * sy + dir.z * cy
    const lookPath = tmp.q.set(a.x + fx * 6, a.y - 0.24 + Math.tan(s.pitch) * 6, a.z + fz * 6)

    // intro: a wide view across the garden, gliding forward and down into the flowers
    const e = s.intro
    s.pos.set(THREE.MathUtils.lerp(a.x + 3, a.x, e), THREE.MathUtils.lerp(a.y + 4.2, a.y, e), THREE.MathUtils.lerp(a.z + 16, a.z, e))
    s.look.set(THREE.MathUtils.lerp(a.x - 1, lookPath.x, e), THREE.MathUtils.lerp(a.y - 1.2, lookPath.y, e), THREE.MathUtils.lerp(a.z - 14, lookPath.z, e))
    // exploring a flower
    if (s.f > 0) {
      s.pos.lerp(s.focusPos, s.f)
      s.look.lerp(s.focusLook, s.f)
    }
    camera.position.copy(s.pos)
    camera.lookAt(s.look)
    if (Math.abs(useValley.getState().scrolled - s.p) > 0.01) useValley.getState().set({ scrolled: s.p })
  })
  return null
}
