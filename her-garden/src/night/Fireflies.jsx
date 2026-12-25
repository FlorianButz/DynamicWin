import { useMemo } from 'react'
import * as THREE from 'three'
import { rng, heightAt, PATH } from '../world/terrain'
import { windUniforms } from '../shaders/wind'
import { tod } from './tod'

/** fireflies: tiny warm lights that wake up after sunset, drift low over the flowers and blink */
export default function Fireflies({ count = 1400, from = 0.17, to = 0.42 }) {
  const pts = useMemo(() => {
    const R = rng(77), p = new Float32Array(count * 3), s = new Float32Array(count * 4), a = new THREE.Vector3(), b = new THREE.Vector3()
    for (let i = 0; i < count; i++) {
      const u = from + R() * (to - from)
      PATH.getPointAt(u, a); PATH.getTangentAt(u, b)
      const side = (R() < 0.5 ? -1 : 1) * (0.4 + Math.pow(R(), 1.6) * 9)
      const x = a.x - b.z * side, z = a.z + b.x * side
      p.set([x, heightAt(x, z) + 0.15 + Math.pow(R(), 1.5) * 2.2, z], i * 3)
      s.set([R(), R(), R(), R()], i * 4)
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(p, 3))
    g.setAttribute('aS', new THREE.BufferAttribute(s, 4))
    const m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uTime: windUniforms.uTime, uNight: tod.uNight, uPx: { value: Math.min(window.devicePixelRatio, 2) } },
      vertexShader: /* glsl */ `uniform float uTime, uNight, uPx; attribute vec4 aS; varying float vA;
        void main(){
          float t = uTime;
          vec3 p = position + vec3(sin(t * (0.3 + aS.x * 0.4) + aS.y * 40.0) * 0.6, sin(t * (0.5 + aS.z * 0.5) + aS.x * 20.0) * 0.25, cos(t * (0.35 + aS.y * 0.3) + aS.z * 30.0) * 0.6);
          vec4 mv = viewMatrix * vec4(p, 1.0);
          float blink = pow(max(0.0, sin(t * (1.2 + aS.w * 1.6) + aS.x * 60.0)), 3.0);
          float wake = smoothstep(0.35 + aS.y * 0.45, 0.6 + aS.y * 0.4, uNight);
          vA = wake * (0.15 + 0.85 * blink) * smoothstep(40.0, 6.0, -mv.z) * smoothstep(0.8, 2.5, -mv.z);
          gl_PointSize = min((2.0 + aS.z * 2.5) * uPx * 20.0 / -mv.z, 14.0 * uPx);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `varying float vA; void main(){ float d = length(gl_PointCoord - 0.5); float core = smoothstep(0.5, 0.0, d); core *= core;
          gl_FragColor = vec4(vec3(1.0, 0.86, 0.38) * core * vA * 14.0, 1.0); }`,
    })
    const o = new THREE.Points(g, m)
    o.frustumCulled = false
    return o
  }, [count, from, to])
  return <primitive object={pts} />
}
