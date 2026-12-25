// Shared GPU wind: layered travelling waves + gusts, plus a soft push away from the mouse.
import * as THREE from 'three'

export const windUniforms = {
  uTime: { value: 0 },
  uPointer: { value: new THREE.Vector3(0, -100, 0) },
  uPointerOn: { value: 0 },
  uWindStrength: { value: 1 },
}

export const windGLSL = /* glsl */ `
  uniform float uTime, uPointerOn, uWindStrength;
  uniform vec3 uPointer;
  float gustAt(vec2 p, float t) {
    return 0.6 + 0.4 * sin(t * 0.21 + p.x * 0.013) + 0.55 * pow(max(0.5 + 0.5 * sin(t * 0.37 - p.x * 0.05 - p.y * 0.035), 0.0), 6.0);
  }
  // horizontal displacement for a point at height k (0 root .. 1 tip) of a plant rooted at p
  vec2 windAt(vec2 p, float k, float flex, float t) {
    float g = gustAt(p, t) * uWindStrength;
    float w = sin(t * 1.3 + p.x * 0.35 + p.y * 0.21) * 0.6 + sin(t * 2.3 + p.x * 0.9 - p.y * 0.6) * 0.25 + sin(t * 0.7 - p.y * 0.12) * 0.5;
    vec2 d = vec2(0.85, 0.35) * (w * 0.55 + 0.45) * g + vec2(-0.3, 0.8) * sin(t * 1.9 + p.x * 1.7) * 0.18;
    return d * flex * k * k;
  }
  vec2 pointerPush(vec2 p, float k, float flex) {
    vec2 dv = p - uPointer.xz;
    float d = length(dv);
    float f = uPointerOn * smoothstep(2.6, 0.0, d);
    return (d > 1e-3 ? dv / d : vec2(0.0)) * f * 0.55 * k * k * flex;
  }
`
