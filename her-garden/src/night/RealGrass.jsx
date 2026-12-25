import { useMemo } from 'react'
import * as THREE from 'three'
import { rng, heightAt, PATH } from '../world/terrain'
import { windUniforms, windGLSL } from '../shaders/wind'
import { SUN, FOG } from '../world/Landscape'

/** a dense, natural meadow for the stretch the camera walks through: thin curved blades growing in tufts,
 *  each with its own shade (fresh, yellow-green, blue-green, some dry straw), dark at the roots and glowing when backlit */
export default function RealGrass({ blades = 200000, from = 0.12, to = 0.32, width = 9 }) {
  const mesh = useMemo(() => {
    const SEG = 6, pos = [], idx = []
    for (let i = 0; i <= SEG; i++) { const k = i / SEG; pos.push(-0.5, k, 0, 0.5, k, 0) }
    for (let i = 0; i < SEG; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2)
    const g = new THREE.InstancedBufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    g.setIndex(idx)
    const R = rng(77177)
    const aRoot = new Float32Array(blades * 4), aShape = new Float32Array(blades * 4)
    const a = new THREE.Vector3(), b = new THREE.Vector3()
    let n = 0
    while (n < blades) {
      // a tuft: 6-16 blades from one spot, leaning outward
      const u = from + R() * (to - from)
      PATH.getPointAt(u, a); PATH.getTangentAt(u, b)
      const side = (R() - 0.5) * 2 * width
      const tx = a.x - b.z * side, tz = a.z + b.x * side
      const tuftH = 0.22 + Math.pow(R(), 1.3) * 0.38, kind = R()
      const m = 6 + Math.floor(R() * 11)
      for (let j = 0; j < m && n < blades; j++, n++) {
        const ang = R() * Math.PI * 2, rr = Math.sqrt(R()) * 0.07
        const x = tx + Math.cos(ang) * rr, z = tz + Math.sin(ang) * rr
        const h = tuftH * (0.55 + R() * 0.6) * (R() < 0.04 ? 1.6 : 1)      // a few seed stalks stand taller
        aRoot.set([x, heightAt(x, z) - 0.01, z, ang + (R() - 0.5) * 0.9], n * 4)
        aShape.set([h, 0.006 + R() * 0.009, 0.15 + R() * 0.55, kind < 0.12 ? 3.5 + R() * 0.5 : Math.floor(kind * 3.4) + R() * 0.6], n * 4)
      }
    }
    g.setAttribute('aRoot', new THREE.InstancedBufferAttribute(aRoot, 4))
    g.setAttribute('aShape', new THREE.InstancedBufferAttribute(aShape, 4))
    g.instanceCount = n
    const mat = new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      uniforms: { ...windUniforms, uSun: { value: SUN }, uFog: { value: FOG.color } },
      vertexShader: /* glsl */ `${windGLSL}
        uniform vec3 uSun;
        attribute vec4 aRoot, aShape;      // root xyz + facing ;  height, width, lean, colour family
        varying float vK, vKind, vLight, vBack, vFog;
        void main(){
          float k = position.y, h = aShape.x, lean = aShape.z;
          // curved blade: it bends over along its facing direction, more toward the tip
          float fwd = lean * k * k * h, up = h * k * (1.0 - 0.3 * lean * k);
          float wdt = aShape.y * pow(max(1.0 - k, 1e-4), 0.6) * (k > 0.999 ? 0.0 : 1.0);
          float c = cos(aRoot.w), s = sin(aRoot.w);
          vec3 dir = vec3(c, 0.0, s), side = vec3(-s, 0.0, c);
          vec3 wp = aRoot.xyz + side * position.x * wdt + dir * fwd + vec3(0.0, up, 0.0);
          vec2 off = windAt(aRoot.xz, k, 0.45 * h, uTime);
          wp.xz += off; wp.y -= dot(off, off) * 0.4;
          vec3 nrm = normalize(cross(side, normalize(dir * 2.0 * lean * k * h + vec3(0.0, h, 0.0))));
          vLight = 0.35 + 0.65 * abs(dot(nrm, uSun));
          vec3 vd = normalize(wp - cameraPosition);
          vBack = pow(max(dot(vd, uSun), 1e-4), 4.0);
          vK = k; vKind = aShape.w;
          vec4 mv = viewMatrix * vec4(wp, 1.0);
          vFog = smoothstep(18.0, 230.0, -mv.z);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uFog;
        varying float vK, vKind, vLight, vBack, vFog;
        void main(){
          float f = floor(vKind), v = fract(vKind);
          vec3 mid = f < 0.5 ? vec3(0.27, 0.5, 0.13) : f < 1.5 ? vec3(0.45, 0.56, 0.17) : f < 2.5 ? vec3(0.2, 0.44, 0.24) : f < 3.5 ? vec3(0.36, 0.52, 0.16) : vec3(0.66, 0.57, 0.33);
          mid *= 0.85 + 0.3 * v;
          vec3 tip = mix(mid * 1.25, vec3(0.78, 0.72, 0.42), f > 3.5 ? 0.5 : 0.18);
          vec3 root = vec3(0.07, 0.11, 0.04);
          vec3 col = mix(root, mid, smoothstep(0.0, 0.45, vK));
          col = mix(col, tip, smoothstep(0.55, 1.0, vK));
          col = pow(max(col, vec3(1e-4)), vec3(2.2));
          col *= mix(0.28, 1.0, pow(max(vK, 1e-4), 0.55)) * (0.4 + 0.75 * vLight) * vec3(1.05, 0.96, 0.82);   // shade at the roots, warm sun
          col += vec3(0.5, 0.58, 0.1) * vBack * vK * 0.7;                                          // light coming through the blades
          col = mix(col, uFog, vFog);
          if (any(isnan(col))) col = vec3(0.02, 0.04, 0.01);
          gl_FragColor = vec4(col, 1.0);
        }`,
    })
    const o = new THREE.Mesh(g, mat)
    o.frustumCulled = false
    return o
  }, [blades, from, to, width])
  return <primitive object={mesh} />
}
