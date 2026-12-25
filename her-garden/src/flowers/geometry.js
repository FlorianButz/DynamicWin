// Procedural flower models. Each is real 3D geometry — individual curved petals, a centre,
// a stem and leaves — merged into one BufferGeometry per species for instancing.
// Extra attributes: aK = height fraction (0 root .. 1 head) for wind bending,
//                   aPetal = 1 on petals (receives the per-instance colour tint), 0 elsewhere.
import * as THREE from 'three'

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z)
const HEAD = 1.6 // storybook proportions: generous blooms

class Builder {
  constructor(height) {
    this.H = height
    this.pos = []
    this.col = []
    this.k = []
    this.pet = []
    this.idx = []
  }
  vert(p, c, petal) {
    this.pos.push(p.x, p.y, p.z)
    this.col.push(c.r, c.g, c.b)
    this.k.push(Math.max(0, Math.min(1.2, p.y / this.H)))
    this.pet.push(petal ? 1 : 0)
    return this.pos.length / 3 - 1
  }
  /** grid surface f(u, v) -> point, colour(u, v) */
  grid(nu, nv, f, color, petal = false) {
    const base = this.pos.length / 3
    for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) this.vert(f(i / nu, j / nv), color(i / nu, j / nv), petal)
    for (let i = 0; i < nu; i++)
      for (let j = 0; j < nv; j++) {
        const a = base + i * (nv + 1) + j, b = a + nv + 1
        this.idx.push(a, b, a + 1, b, b + 1, a + 1)
      }
  }
  /** stem / stalk along a curve */
  tube(curve, r0, r1, color, radial = 5, segs = 6) {
    const frames = curve.computeFrenetFrames(segs, false)
    this.grid(segs, radial, (u, v) => {
      const i = Math.round(u * segs)
      const p = curve.getPointAt(u)
      const a = v * Math.PI * 2, r = r0 + (r1 - r0) * u
      return p.addScaledVector(frames.normals[i], Math.cos(a) * r).addScaledVector(frames.binormals[i], Math.sin(a) * r)
    }, (u) => color.clone().multiplyScalar(0.75 + 0.35 * u))
  }
  /** a leaf: tapered, folded along its midrib, curving down toward the tip */
  leaf(base, dir, len, wid, color, fold = 0.35, droop = 0.4) {
    const d = dir.clone().normalize()
    const side = d.clone().cross(V(0, 1, 0)).normalize()
    if (side.lengthSq() < 0.1) side.set(1, 0, 0)
    const up = side.clone().cross(d).normalize()
    this.grid(5, 4, (u, v) => {
      const s = v * 2 - 1
      const w = wid * Math.pow(Math.sin(Math.PI * Math.pow(u, 0.7)), 0.9)
      return base.clone().addScaledVector(d, u * len).addScaledVector(side, s * w)
        .addScaledVector(up, Math.abs(s) * w * fold - droop * u * u * len)
    }, (u, v) => color.clone().multiplyScalar(0.7 + 0.45 * u * (1 - Math.abs(v * 2 - 1) * 0.3)))
  }
  /**
   * a petal around a flower centre: theta = direction around the stem, tilt = angle above horizontal,
   * cup = curl across the width, curl = bend along the length, shape(u) = half-width profile.
   */
  petal(c, theta, tilt, len, wid, color, { cup = 0.3, curl = 0, shape, notch = 0, segU = 4, segV = 3, dark = 0.55, lift = 0 } = {}) {
    len *= HEAD; wid *= HEAD; lift *= HEAD
    const radial = V(Math.cos(theta), 0, Math.sin(theta))
    const side = V(-Math.sin(theta), 0, Math.cos(theta))
    const sh = shape || ((u) => Math.sin(Math.PI * Math.pow(u, 0.75)))
    this.grid(segU, segV, (u, v) => {
      const s = v * 2 - 1
      const a = tilt + curl * u
      const dirU = radial.clone().multiplyScalar(Math.cos(a)).add(V(0, Math.sin(a), 0))
      const nrm = radial.clone().multiplyScalar(-Math.sin(a)).add(V(0, Math.cos(a), 0))
      let L = u * len
      if (notch) L -= notch * len * (1 - Math.abs(s)) * Math.pow(u, 6)
      const w = wid * sh(u)
      return c.clone().addScaledVector(dirU, L).addScaledVector(side, s * w).addScaledVector(nrm, cup * w * s * s + lift * u)
    }, (u, v) => color.clone().multiplyScalar(dark + (1.12 - dark) * Math.pow(u, 0.7) - 0.08 * Math.abs(v * 2 - 1)), true)
  }
  dome(c, r, h, color, seg = 6, petal = false) {
    r *= HEAD; h *= HEAD
    this.grid(seg, seg * 2, (u, v) => {
      const th = u * Math.PI * 0.5, ph = v * Math.PI * 2
      return c.clone().add(V(Math.sin(th) * Math.cos(ph) * r, Math.cos(th) * h, Math.sin(th) * Math.sin(ph) * r))
    }, (u) => color.clone().multiplyScalar(1.05 - 0.35 * u), petal)
  }
  blob(c, rx, ry, rz, color, petal = false, seg = 4) {
    rx *= HEAD; ry *= HEAD; rz *= HEAD
    this.grid(seg, seg + 1, (u, v) => {
      const th = u * Math.PI, ph = v * Math.PI * 2
      return c.clone().add(V(Math.sin(th) * Math.cos(ph) * rx, Math.cos(th) * ry, Math.sin(th) * Math.sin(ph) * rz))
    }, (u) => color.clone().multiplyScalar(1.1 - 0.4 * u), petal)
  }
  build() {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3))
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3))
    g.setAttribute('aK', new THREE.Float32BufferAttribute(this.k, 1))
    g.setAttribute('aPetal', new THREE.Float32BufferAttribute(this.pet, 1))
    g.setIndex(this.idx)
    g.computeVertexNormals()
    // Petal tips and cone points are degenerate (zero-area triangles) and get zero-length normals.
    // normalize(0) is NaN on NVIDIA/AMD GPUs, and bloom then smears that NaN into a black screen.
    const n = g.attributes.normal.array
    for (let i = 0; i < n.length; i += 3) {
      const l = Math.hypot(n[i], n[i + 1], n[i + 2])
      if (!(l > 1e-4)) { n[i] = 0; n[i + 1] = 1; n[i + 2] = 0 }
    }
    g.computeBoundingSphere()
    return g
  }
}

const C = (h) => new THREE.Color(h)
const STEM = C('#4c8a2f'), LEAF = C('#3f8a2c'), LEAF2 = C('#5a9a3a')
const stemCurve = (h, bx = 0.04, bz = 0.02) =>
  new THREE.CatmullRomCurve3([V(0, 0, 0), V(bx * 0.4, h * 0.35, bz * 0.3), V(bx, h * 0.7, bz), V(bx * 0.6, h, bz * 0.5)])
const top = (h, bx = 0.04, bz = 0.02) => V(bx * 0.6, h, bz * 0.5)

export const SPECIES = {
  poppy: {
    name: 'Corn poppy', latin: 'Papaver rhoeas', weight: 1.1, scale: [0.85, 1.25], tints: ['#ffffff'],
    build() {
      const h = 0.95, b = new Builder(h), c = top(h)
      b.tube(stemCurve(h, 0.08, 0.03), 0.012, 0.009, STEM)
      b.leaf(V(0, 0.12, 0), V(1, 0.5, 0.2), 0.22, 0.04, LEAF)
      b.leaf(V(0, 0.2, 0), V(-0.8, 0.6, -0.3), 0.2, 0.035, LEAF)
      const red = C('#e0301c')
      for (let i = 0; i < 4; i++) b.petal(c, (i / 4) * Math.PI * 2, 0.55, 0.15, 0.13, red, { cup: 0.5, curl: 0.5, dark: 0.45, segU: 5, segV: 4 })
      for (let i = 0; i < 4; i++) b.petal(c.clone().add(V(0, 0.01, 0)), (i / 4 + 0.125) * Math.PI * 2, 0.95, 0.12, 0.11, red, { cup: 0.6, curl: 0.4, dark: 0.35 })
      b.dome(c.clone().add(V(0, 0.005, 0)), 0.025, 0.025, C('#1a1a12'))
      b.dome(c.clone().add(V(0, 0.02, 0)), 0.015, 0.012, C('#6f8a3a'))
      return b.build()
    },
  },
  rose: {
    name: 'Garden rose', latin: 'Rosa × centifolia', weight: 0.7, scale: [0.85, 1.15], tints: ['#ffffff', '#ffe0ea', '#ffd0dc'],
    build() {
      const h = 0.85, b = new Builder(h), c = top(h, 0.03, 0.03)
      b.tube(stemCurve(h, 0.03, 0.03), 0.014, 0.011, C('#3f7a2a'))
      for (const [y, a] of [[0.3, 0.4], [0.5, 2.6], [0.66, 4.4]]) b.leaf(V(0.01, y, 0), V(Math.cos(a), 0.45, Math.sin(a)), 0.13, 0.045, C('#2f6e26'), 0.2, 0.25)
      for (let i = 0; i < 5; i++) b.petal(c.clone().add(V(0, -0.05, 0)), i * 1.257 + 0.3, -0.25, 0.06, 0.02, C('#3f7a2a'), { cup: 0.2, dark: 0.8, segU: 2, segV: 2 })
      const pink = C('#f07a9e')
      const rings = [[3, 1.35, 0.05, 0.05, 0.03], [5, 1.05, 0.07, 0.06, 0.015], [6, 0.7, 0.09, 0.075, 0.0], [7, 0.35, 0.105, 0.085, -0.012]]
      rings.forEach(([n, tilt, len, wid, dy], r) => {
        for (let i = 0; i < n; i++)
          b.petal(c.clone().add(V(0, dy, 0)), (i / n) * Math.PI * 2 + r * 0.7, tilt, len, wid, pink, { cup: 0.9 - r * 0.12, curl: -0.3 + r * 0.25, dark: 0.5 + r * 0.06, segU: 4, segV: 3, shape: (u) => Math.sqrt(Math.max(0, 1 - Math.pow(2 * u - 1, 2))) })
      })
      return b.build()
    },
  },
  lavender: {
    name: 'Lavender', latin: 'Lavandula angustifolia', weight: 1.0, scale: [0.9, 1.25], tints: ['#ffffff', '#e8dcff'],
    build() {
      const h = 1.0, b = new Builder(h), purple = C('#8566d0')
      ;[[0, 0, 1.0], [0.06, 0.04, 0.88], [-0.05, 0.05, 0.93], [0.02, -0.06, 0.82]].forEach(([dx, dz, sc]) => {
        const hh = h * sc
        const curve = new THREE.CatmullRomCurve3([V(0, 0, 0), V(dx * 0.6, hh * 0.45, dz * 0.6), V(dx, hh, dz)])
        b.tube(curve, 0.005, 0.0035, C('#6f8f5a'), 4, 5)
        // the flower spike: a tapering column of bumpy whorls
        const start = 0.6
        b.grid(14, 7, (u, v) => {
          const t = start + (1 - start) * u, p = curve.getPointAt(Math.min(t, 0.999))
          const whorl = 0.65 + 0.35 * Math.abs(Math.sin(u * Math.PI * 6.5))
          const r = 0.013 * (1 - 0.55 * u) * whorl * 1.6
          const a = v * Math.PI * 2
          return p.add(V(Math.cos(a) * r, 0, Math.sin(a) * r))
        }, (u, v) => purple.clone().multiplyScalar(0.6 + 0.5 * Math.abs(Math.sin(u * Math.PI * 6.5)) + 0.15 * u), true)
      })
      for (let i = 0; i < 6; i++) b.leaf(V(0, 0.02, 0), V(Math.cos(i), 1.2, Math.sin(i)), 0.2, 0.01, C('#8aa87a'), 0.2, 0.3)
      return b.build()
    },
  },
  daisy: {
    name: 'Oxeye daisy', latin: 'Leucanthemum vulgare', weight: 1.0, scale: [0.75, 1.1], tints: ['#ffffff'],
    build() {
      const h = 0.62, b = new Builder(h), c = top(h, 0.03, 0.01)
      b.tube(stemCurve(h, 0.03, 0.01), 0.008, 0.006, STEM)
      b.leaf(V(0, 0.03, 0), V(1, 0.4, 0.3), 0.14, 0.03, LEAF)
      b.leaf(V(0, 0.03, 0), V(-0.7, 0.4, -0.5), 0.13, 0.03, LEAF)
      for (let i = 0; i < 18; i++) b.petal(c, (i / 18) * Math.PI * 2, 0.12, 0.085, 0.016, C('#fbfbf4'), { cup: 0.25, curl: -0.25, dark: 0.85, segU: 3, segV: 2 })
      b.dome(c.clone().add(V(0, 0.004, 0)), 0.032, 0.02, C('#f2c21b'))
      return b.build()
    },
  },
  cosmos: {
    name: 'Cosmos', latin: 'Cosmos bipinnatus', weight: 0.9, scale: [0.9, 1.25], tints: ['#ffffff', '#ffd3e4', '#f59cc4', '#ffffff'],
    build() {
      const h = 1.1, b = new Builder(h), c = top(h, 0.06, -0.02)
      b.tube(stemCurve(h, 0.06, -0.02), 0.007, 0.005, C('#5a9a36'))
      for (let i = 0; i < 5; i++) b.leaf(V(0.01, 0.2 + i * 0.13, 0), V(Math.cos(i * 2.4), 0.6, Math.sin(i * 2.4)), 0.12, 0.008, LEAF2, 0.1, 0.2)
      for (let i = 0; i < 8; i++)
        b.petal(c, (i / 8) * Math.PI * 2 + 0.2, 0.22, 0.12, 0.05, C('#ffffff'), { cup: 0.18, curl: -0.15, notch: 0.12, dark: 0.75, shape: (u) => Math.pow(Math.sin(Math.PI * Math.pow(u, 0.6)), 0.6) * (0.4 + 0.6 * u) })
      b.dome(c.clone().add(V(0, 0.006, 0)), 0.022, 0.016, C('#f4b81c'))
      return b.build()
    },
  },
  cornflower: {
    name: 'Cornflower', latin: 'Centaurea cyanus', weight: 0.8, scale: [0.8, 1.15], tints: ['#ffffff', '#c9d6ff', '#e0e6ff'],
    build() {
      const h = 0.78, b = new Builder(h), c = top(h, 0.04, 0.03), blue = C('#3f68e0')
      b.tube(stemCurve(h, 0.04, 0.03), 0.007, 0.005, C('#6f9a5a'))
      b.leaf(V(0, 0.2, 0), V(1, 0.9, 0), 0.16, 0.012, C('#7aa070'), 0.2, 0.2)
      b.leaf(V(0, 0.35, 0), V(-1, 0.9, 0.3), 0.14, 0.01, C('#7aa070'), 0.2, 0.2)
      b.blob(c.clone().add(V(0, -0.02, 0)), 0.02, 0.025, 0.02, C('#5a7a4a'))
      for (let i = 0; i < 11; i++)
        b.petal(c, (i / 11) * Math.PI * 2, 0.45, 0.06, 0.022, blue, { cup: -0.2, curl: -0.4, dark: 0.6, notch: 0.25, shape: (u) => 0.35 + 0.65 * u })
      for (let i = 0; i < 7; i++) b.petal(c.clone().add(V(0, 0.01, 0)), (i / 7) * Math.PI * 2 + 0.3, 1.2, 0.03, 0.01, C('#4a2a8a'), { cup: 0.2, dark: 0.7, segU: 2, segV: 2 })
      return b.build()
    },
  },
  tulip: {
    name: 'Tulip', latin: 'Tulipa gesneriana', weight: 0.8, scale: [0.85, 1.15], tints: ['#ffffff', '#ffffff', '#fff4e0', '#ff9cb8', '#ff5a6a', '#ffe36a'],
    build() {
      const h = 0.72, b = new Builder(h), c = top(h, 0.01, 0.0), pink = C('#f7f3ee')
      b.tube(stemCurve(h, 0.01, 0.0), 0.011, 0.009, C('#5d9a44'))
      b.leaf(V(0, 0.02, 0), V(0.6, 1.4, 0.1), 0.36, 0.05, C('#6aa65a'), 0.6, 0.15)
      b.leaf(V(0, 0.02, 0), V(-0.6, 1.2, -0.3), 0.32, 0.05, C('#6aa65a'), 0.6, 0.2)
      for (let i = 0; i < 6; i++)
        b.petal(c.clone().add(V(0, -0.01, 0)), (i / 6) * Math.PI * 2 + (i % 2) * 0.3, 1.32 - (i % 2) * 0.08, 0.15, 0.065, pink, { cup: 0.9, curl: -0.25, dark: 0.55, segU: 5, segV: 4, lift: 0.0, shape: (u) => Math.pow(Math.sin(Math.PI * Math.pow(u, 0.8)), 0.6) })
      return b.build()
    },
  },
  marigold: {
    name: 'Marigold', latin: 'Tagetes erecta', weight: 0.8, scale: [0.8, 1.1], tints: ['#ffffff', '#ffe6b0', '#ffd090'],
    build() {
      const h = 0.55, b = new Builder(h), c = top(h, 0.02, 0.02), orange = C('#f4921a')
      b.tube(stemCurve(h, 0.02, 0.02), 0.012, 0.009, C('#3f7a2a'))
      for (let i = 0; i < 5; i++) b.leaf(V(0, 0.08 + i * 0.07, 0), V(Math.cos(i * 2.2), 0.5, Math.sin(i * 2.2)), 0.12, 0.03, C('#2f6a24'), 0.3, 0.3)
      for (let r = 0; r < 4; r++) {
        const n = 13 - r * 2
        for (let i = 0; i < n; i++)
          b.petal(c.clone().add(V(0, r * 0.012, 0)), (i / n) * Math.PI * 2 + r * 0.4, 0.15 + r * 0.38, 0.065 - r * 0.009, 0.03, orange, { cup: 0.5, curl: 0.2, notch: 0.15, dark: 0.55 + r * 0.08, segU: 3, segV: 2 })
      }
      b.dome(c.clone().add(V(0, 0.04, 0)), 0.02, 0.012, C('#e07a10'))
      return b.build()
    },
  },
  sunflower: {
    name: 'Sunflower', latin: 'Helianthus annuus', weight: 0.55, scale: [0.9, 1.15], tints: ['#ffffff', '#ffe6a0'],
    build() {
      const h = 1.45, b = new Builder(h)
      const curve = new THREE.CatmullRomCurve3([V(0, 0, 0), V(0.03, h * 0.5, 0.02), V(0.06, h * 0.9, 0.06), V(0.05, h, 0.12)])
      b.tube(curve, 0.022, 0.016, C('#4f8a2c'), 6, 7)
      for (const [y, a] of [[0.35, 0.3], [0.55, 2.5], [0.75, 4.6], [0.95, 1.4]]) b.leaf(V(0.02, y, 0.01), V(Math.cos(a), 0.35, Math.sin(a)), 0.26, 0.1, C('#3f7f2a'), 0.25, 0.35)
      // the head faces the viewer side, tilted forward
      const c = V(0.05, h, 0.14)
      const face = (p) => p.clone().sub(c).applyAxisAngle(V(1, 0, 0), 1.15).add(c)
      const yellow = C('#ffc21a')
      const sub = new Builder(h)
      for (let r = 0; r < 2; r++) for (let i = 0; i < 18; i++)
        sub.petal(c, (i / 18) * Math.PI * 2 + r * 0.17, 0.05 + r * 0.25, 0.1 - r * 0.012, 0.022, yellow, { cup: 0.25, curl: -0.15, dark: 0.7, segU: 3, segV: 2 })
      sub.dome(c.clone().add(V(0, -0.005, 0)), 0.055, 0.02, C('#3a2210'), 7)
      sub.dome(c.clone().add(V(0, 0.002, 0)), 0.03, 0.022, C('#5a3a12'), 5)
      // tilt the whole head toward the viewer
      for (let i = 0; i < sub.pos.length; i += 3) {
        const p = face(V(sub.pos[i], sub.pos[i + 1], sub.pos[i + 2]))
        b.pos.push(p.x, p.y, p.z)
      }
      const off = b.k.length
      b.col.push(...sub.col)
      b.k.push(...sub.k.map(() => 1))
      b.pet.push(...sub.pet)
      b.idx.push(...sub.idx.map((i) => i + off))
      return b.build()
    },
  },
  iris: {
    name: 'Bearded iris', latin: 'Iris germanica', weight: 0.6, scale: [0.85, 1.1], tints: ['#ffffff', '#e8d8ff', '#d6c4ff'],
    build() {
      const h = 0.95, b = new Builder(h), c = top(h, 0.02, 0.0), violet = C('#6a3fc8')
      b.tube(stemCurve(h, 0.02, 0.0), 0.01, 0.008, C('#5a8a4a'))
      for (let i = 0; i < 4; i++) b.leaf(V(0, 0.01, 0), V(Math.cos(i * 1.6) * 0.25, 1.5, Math.sin(i * 1.6) * 0.25), 0.55, 0.035, C('#6a9a5a'), 0.5, 0.05)
      // three falls (drooping petals with a golden beard) and three upright standards
      for (let i = 0; i < 3; i++) {
        const th = (i / 3) * Math.PI * 2
        b.petal(c, th, 0.35, 0.1, 0.05, violet, { cup: -0.25, curl: -1.5, dark: 0.45, segU: 5, segV: 3 })
        b.petal(c.clone().add(V(0, 0.004, 0)), th, 0.6, 0.04, 0.008, C('#f2c23a'), { cup: 0.4, curl: -0.6, dark: 0.9, segU: 2, segV: 2 })
        b.petal(c, th + Math.PI / 3, 1.25, 0.09, 0.045, violet.clone().multiplyScalar(1.25), { cup: 0.8, curl: 0.5, dark: 0.6, segU: 4, segV: 3 })
      }
      return b.build()
    },
  },
  meadow: {
    name: 'Meadow flower', latin: 'Mixed wildflowers', weight: 1.15, scale: [0.7, 1.15], tints: ['#ffe14a', '#ff9ec8', '#ffffff', '#9fc4ff', '#c79cff', '#ffb36a'],
    build() {
      const h = 0.4, b = new Builder(h), c = top(h, 0.02, 0.0)
      b.tube(stemCurve(h, 0.02, 0.0), 0.005, 0.004, STEM, 4, 4)
      b.leaf(V(0, 0.02, 0), V(1, 0.6, 0.2), 0.08, 0.016, LEAF)
      for (let i = 0; i < 5; i++) b.petal(c, (i / 5) * Math.PI * 2, 0.3, 0.05, 0.024, C('#ffffff'), { cup: 0.3, dark: 0.75, segU: 3, segV: 2 })
      b.dome(c.clone().add(V(0, 0.003, 0)), 0.012, 0.008, C('#f0b020'))
      return b.build()
    },
  },
}
export const SPECIES_KEYS = Object.keys(SPECIES)
