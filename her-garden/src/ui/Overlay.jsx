import { useValley } from '../store'
import { setAmbience } from '../audio/ambience'

const Icon = {
  soundOn: <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9H4z" /><path d="M16 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12" fill="none" /></svg>,
  soundOff: <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9H4z" /><path d="M17 9.5l5 5M22 9.5l-5 5" fill="none" /></svg>,
  full: <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" fill="none" /></svg>,
}

export default function Overlay() {
  const { started, scrolled, focus, sound, set } = useValley()
  const toggleSound = () => { setAmbience(!sound); set({ sound: !sound }) }
  const toggleFull = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.())

  return (
    <div className="ui">
      <header className="bar">
        <span className="brand">Where flowers dream<small>Step into a world that blooms with life</small></span>
        <nav>
          <button className="pill" onClick={toggleSound} aria-pressed={sound} title="Nature sounds">
            {sound ? Icon.soundOn : Icon.soundOff}<span>{sound ? 'Sound on' : 'Sound off'}</span>
          </button>
          <button className="pill icon" onClick={toggleFull} aria-label="Fullscreen" title="Fullscreen">{Icon.full}</button>
        </nav>
      </header>

      <div className={`scroll-hint ${started && scrolled < 0.02 && !focus ? 'on' : ''}`}>
        <span className="track"><span className="dot" /></span>
        <span>Scroll to wander · tap a flower</span>
      </div>

      <div className="journey" aria-hidden="true"><span style={{ transform: `scaleY(${scrolled})` }} /></div>

      <div className={`focus-card ${focus ? 'on' : ''}`}>
        {focus && (
          <>
            <strong>{focus.name}</strong>
            <em>{focus.latin}</em>
            <button className="pill" onClick={() => set({ focus: null })}>Return to the path</button>
          </>
        )}
      </div>
    </div>
  )
}
