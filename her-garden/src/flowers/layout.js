// Where every 3D flower grows: a dense band either side of the camera's path, planted in
// single-species drifts (each species has its own noise field) with no gaps of bare grass.
import { SPECIES, SPECIES_KEYS } from './geometry'
import { rng, fbm, noise2, heightAt, distToPath, PATH, DETAIL_BAND, NEAR } from '../world/terrain'
import * as THREE from 'three'

// poppies and cosmos now come from the photo asset library (garden/PhotoFlowers.jsx)
const PHOTO_SPECIES = new Set(['poppy', 'cosmos'])

export function layoutFlowers(density = 1) {
  const R = rng(7)
  const out = Object.fromEntries(SPECIES_KEYS.map((k) => [k, []]))
  const heads = []
  const step = 0.36 / Math.sqrt(density)
  const offs = SPECIES_KEYS.map((_, i) => [i * 37.1, i * 91.7])
  const xs = PATH.getSpacedPoints(60).map((p) => p.x)
  const x0 = Math.min(...xs) - DETAIL_BAND - 1, x1 = Math.max(...xs) + DETAIL_BAND + 1
  for (let z = NEAR.z0; z < NEAR.z1; z += step) {
    for (let x = x0; x < x1; x += step) {
      const px = x + (R() - 0.5) * step * 1.3, pz = z + (R() - 0.5) * step * 1.3
      const dp = distToPath(px, pz)
      if (dp > DETAIL_BAND || dp < 0.22) continue
      // dense everywhere, a little denser in drifts; slightly sparser right beside the camera
      const dens = (0.72 + 0.28 * THREE.MathUtils.smoothstep(fbm(px * 0.08 + 3, pz * 0.08), 0.3, 0.6)) * (dp < 0.6 ? 0.6 : dp < 1.2 ? 0.75 : 1)
      if (R() > dens) continue
      let best = 'meadow', bw = -1
      SPECIES_KEYS.forEach((k, i) => {
        if (PHOTO_SPECIES.has(k)) return
        const n = noise2(px * 0.13 + offs[i][0], pz * 0.13 + offs[i][1])
        const w = SPECIES[k].weight * Math.pow(n, 3) * (0.7 + R() * 0.6)
        if (w > bw) { bw = w; best = k }
      })
      // tall flowers stay back from the path so they never wall off the view
      if ((best === 'sunflower' || best === 'cosmos') && dp < 2.2) best = 'meadow'
      // right beside the camera's line only low flowers grow, so the way ahead stays open
      if (dp < 0.6 && best !== 'meadow' && best !== 'daisy') continue
      const sp = SPECIES[best]
      const s = sp.scale[0] + R() * (sp.scale[1] - sp.scale[0])
      const y = heightAt(px, pz)
      const tint = new THREE.Color(sp.tints[Math.floor(R() * sp.tints.length)]).multiplyScalar(0.9 + R() * 0.18)
      out[best].push({ x: px, y, z: pz, rot: R() * Math.PI * 2, s, tilt: (R() - 0.5) * 0.2, tint })
      heads.push({ x: px, y: y + headHeight(best) * s, z: pz, type: best, s })
    }
  }
  return { bySpecies: out, heads }
}

const HEAD_H = { poppy: 0.95, rose: 0.85, lavender: 1.0, daisy: 0.62, cosmos: 1.1, cornflower: 0.78, tulip: 0.8, marigold: 0.58, meadow: 0.4, sunflower: 1.45, iris: 0.95 }
export const headHeight = (k) => HEAD_H[k]
