import { useEffect, useRef, useState } from 'react'

const WAVE_BAR_HEIGHTS = [6, 12, 19, 10, 16, 8, 5] as const

/** Starts a soft generated ambience and returns a function that fades it out. */
const playAmbience = (): (() => void) => {
  const context = new AudioContext()
  const master = context.createGain()
  master.gain.value = 0
  master.gain.linearRampToValueAtTime(0.14, context.currentTime + 1.5)
  master.connect(context.destination)
  // Slowly shifting harmonics, with a different breathing rate for each voice.
  const notes = [110, 164.81, 220, 277.18, 329.63, 493.88, 659.25]
  notes.forEach((frequency, index) => {
    const voice = context.createOscillator()
    const volume = context.createGain()
    const pulse = context.createOscillator()
    const depth = context.createGain()
    voice.frequency.value = frequency
    pulse.frequency.value = 0.03 + index * 0.008
    depth.gain.value = volume.gain.value = 0.38 / (1 + index)
    pulse.connect(depth).connect(volume.gain)
    voice.connect(volume).connect(master)
    voice.start()
    pulse.start()
  })
  return () => {
    master.gain.cancelScheduledValues(context.currentTime)
    master.gain.setTargetAtTime(0, context.currentTime, 0.08)
    window.setTimeout(() => void context.close(), 500)
  }
}

export const LandingSound = () => {
  const [isPlaying, setIsPlaying] = useState(false)
  const stop = useRef<(() => void) | null>(null)
  useEffect(() => () => stop.current?.(), [])

  return (
    <button
      type="button"
      className="sound flex items-center gap-3"
      aria-pressed={isPlaying}
      onClick={() => {
        if (isPlaying) {
          stop.current?.()
          stop.current = null
        } else {
          stop.current = playAmbience()
        }
        setIsPlaying(!isPlaying)
      }}
    >
      <span aria-hidden="true" className="wave flex items-center">
        {WAVE_BAR_HEIGHTS.map((height, index) => (
          <i
            key={height}
            style={{ height, animationDelay: `${-index * 0.23}s` }}
          />
        ))}
      </span>
      Sound {isPlaying ? 'on' : 'off'}
    </button>
  )
}
