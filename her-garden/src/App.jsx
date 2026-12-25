import { Suspense } from 'react'
import { Canvas } from '@react-three/fiber'
import * as THREE from 'three'
import World from './World'
import Overlay from './ui/Overlay'
import { REEL, CODE, SCENE_H } from './night/tod'
import { CodeEditor } from './night/CodeEditor'
import { ReelOverlay } from './night/Reel'

// ?q=low | medium | high (default high). Lower it on laptops with integrated graphics.
const quality = new URLSearchParams(window.location.search).get('q') || 'high'

export default function App() {
  return (
    <>
      <div style={CODE ? { position: 'fixed', left: 0, top: 0, width: '100%', height: SCENE_H } : { position: 'fixed', inset: 0 }}>
      <Canvas
        frameloop={REEL ? 'never' : 'always'}
        shadows
        dpr={[1, quality === 'low' ? 1.25 : 1.75]}
        gl={{ preserveDrawingBuffer: REEL, antialias: false, powerPreference: 'high-performance', toneMapping: THREE.ACESFilmicToneMapping, toneMappingExposure: 1.05 }}
        camera={{ fov: CODE ? 48 : 55, near: 0.05, far: 2000, position: [26, 46, 118] }}
      >
        <Suspense fallback={null}>
          <World quality={quality} />
        </Suspense>
      </Canvas>
      </div>
      {CODE && <><style>{'html,body,#root{background:#000 !important}'}</style><CodeEditor /></>}
      {REEL ? <ReelOverlay /> : <Overlay />}
    </>
  )
}
