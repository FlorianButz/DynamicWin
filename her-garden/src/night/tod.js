// Time of day, shared by the sky, lights, colour grade, fireflies and night flowers.
// uDusk: 0 golden hour -> 1 deep sunset.  uNight: 0 day -> 1 moonlit night.
import * as THREE from 'three'

export const tod = {
  uDusk: { value: 0 },
  uNight: { value: 0 },
  uBloomT: { value: 0 },          // seconds since the night flowers started to open
}
export const MOON = new THREE.Vector3(0.42, 0.3, -0.86).normalize()
export const REEL = new URLSearchParams(window.location.search).has('reel')
export const reel = { t: 0 }
export const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t) }

// the colour grade turns daylight into moonlight with this tint (anything brighter than 1.0 keeps glowing)
export const NIGHT_TINT = new THREE.Vector3(0.16, 0.2, 0.32)

/** the 20 s reel timeline: aerial golden hour -> walk -> sunset -> blue hour -> night -> fireflies write "for you" */
export const DUR = 20
export function todAt(t) {
  return { dusk: sm(5.5, 9.5, t) * (1 - sm(10.5, 13.5, t)), night: sm(10, 14, t), bloom: Math.max(0, t - 12.8) }
}

/** ?code: the reel layout with the scene on top and a code editor typing underneath */
export const CODE = new URLSearchParams(window.location.search).has('code')
export const SCENE_H = 860
