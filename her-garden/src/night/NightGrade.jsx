import { forwardRef, useMemo } from 'react'
import { Effect } from 'postprocessing'
import * as THREE from 'three'
import { tod, NIGHT_TINT } from './tod'

// "day for night": warm sunset tint, then cool moonlight. Values above 1.0 (moon, stars, fireflies,
// glowing petals) keep most of their energy, so they shine out of the dark and feed the bloom.
const frag = /* glsl */ `
  uniform float uDusk, uNight; uniform vec3 uTint;
  void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor){
    vec3 c = inputColor.rgb;
    c = mix(c, c * vec3(1.02, 0.74, 0.66) * 0.82, uDusk);
    float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
    vec3 moon = mix(c, vec3(l), 0.45) * uTint + max(c - 1.0, 0.0) * 0.55;
    outputColor = vec4(mix(c, moon, uNight), inputColor.a);
  }`
class NightGradeEffect extends Effect {
  constructor() {
    super('NightGrade', frag, { uniforms: new Map([['uDusk', tod.uDusk], ['uNight', tod.uNight], ['uTint', new THREE.Uniform(NIGHT_TINT)]]) })
  }
}
export const NightGrade = forwardRef(function NightGrade(_, ref) {
  const effect = useMemo(() => new NightGradeEffect(), [])
  return <primitive ref={ref} object={effect} dispose={null} />
})
