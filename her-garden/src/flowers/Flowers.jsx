import { useMemo } from 'react'
import * as THREE from 'three'
import { SPECIES, SPECIES_KEYS } from './geometry'
import { layoutFlowers } from './layout'
import { windUniforms, windGLSL } from '../shaders/wind'
import { setHeads } from '../store'
import { SUN } from '../world/Landscape'

/** One InstancedMesh per species. Wind and the mouse bend them on the GPU. */
function flowerMaterial() {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.62, metalness: 0 })
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, windUniforms)
    sh.uniforms.uSun = { value: SUN }
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\n${windGLSL}\nattribute float aK;\nattribute float aPetal;\nattribute vec3 aTint;\nvarying float vGlow;\nvarying vec3 vWPos;\nvarying float vPetal;`)
      .replace('#include <color_vertex>', `#include <color_vertex>\n  vColor.rgb *= mix(vec3(1.0), aTint, aPetal);`)
      .replace(
        '#include <project_vertex>',
        `vec4 wp = modelMatrix * instanceMatrix * vec4(transformed, 1.0);
        vec3 root = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
        float flex = 0.16 * length(instanceMatrix[1].xyz);
        vec2 off = windAt(root.xz, aK, flex, uTime) + pointerPush(root.xz, aK, flex * 2.2);
        wp.xz += off;
        wp.y -= dot(off, off) * 0.6;
        vGlow = aPetal * uPointerOn * smoothstep(2.4, 0.0, length(root.xz - uPointer.xz));
        vWPos = wp.xyz;
        vPetal = aPetal;
        vec4 mvPosition = viewMatrix * wp;
        gl_Position = projectionMatrix * mvPosition;`
      )
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying float vGlow;\nvarying vec3 vWPos;\nvarying float vPetal;\nuniform vec3 uSun;`)
      .replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
  if (!(dot(normal, normal) > 1e-6)) normal = vec3(0.0, 0.0, 1.0);`)
      .replace('#include <dithering_fragment>', `#include <dithering_fragment>
  if (any(isnan(gl_FragColor)) || any(isinf(gl_FragColor))) gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n  totalEmissiveRadiance += diffuseColor.rgb * (0.12 + vGlow * 0.35);
  // golden-hour translucency: petals glow when you look toward the low sun through them
  float back = pow(max(dot(normalize(vWPos - cameraPosition), uSun), 0.0), 4.0);
  totalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.78, 0.5) * back * (0.25 + 0.5 * vPetal);`)
  }
  return m
}

export default function Flowers({ density = 1 }) {
  const meshes = useMemo(() => {
    const { bySpecies, heads } = layoutFlowers(density)
    setHeads('mesh', heads)
    const mat = flowerMaterial()
    const dummy = new THREE.Object3D()
    return SPECIES_KEYS.map((k) => {
      const list = bySpecies[k]
      const geo = SPECIES[k].build()
      const tint = new Float32Array(list.length * 3)
      const mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, list.length))
      list.forEach((f, i) => {
        dummy.position.set(f.x, f.y - 0.02, f.z)
        dummy.rotation.set(f.tilt, f.rot, f.tilt * 0.6)
        dummy.scale.setScalar(f.s)
        dummy.updateMatrix()
        mesh.setMatrixAt(i, dummy.matrix)
        tint.set([f.tint.r, f.tint.g, f.tint.b], i * 3)
      })
      geo.setAttribute('aTint', new THREE.InstancedBufferAttribute(tint, 3))
      mesh.count = list.length
      mesh.frustumCulled = false
      mesh.receiveShadow = true
      return mesh
    })
  }, [density])
  console.info('[valley] 3D flowers:', meshes.reduce((a, m) => a + m.count, 0))
  return <group>{meshes.map((m, i) => <primitive key={i} object={m} />)}</group>
}
