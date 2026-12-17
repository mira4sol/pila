import { useEffect, useState } from 'react'
import { Link } from '@tanstack/react-router'
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Pause,
  Play,
  RotateCcw,
} from 'lucide-react'
import { LANDING_STEPS } from './landing-content'
import { LandingPhone } from './landing-phone'

const SCENE_DURATION_MS = 7000
const TICK_MS = 100
const TOTAL_MS = LANDING_STEPS.length * SCENE_DURATION_MS
const LAST_STEP = LANDING_STEPS.length - 1

export const LandingWalkthrough = () => {
  const [elapsed, setElapsed] = useState(0)
  const [isPaused, setIsPaused] = useState(false)
  const isFinished = elapsed >= TOTAL_MS
  const step = Math.min(Math.floor(elapsed / SCENE_DURATION_MS), LAST_STEP)
  const { title, detail } = LANDING_STEPS[step] ?? LANDING_STEPS[0]

  useEffect(() => {
    if (isPaused || isFinished) return
    const timer = window.setInterval(
      () => setElapsed((t) => t + TICK_MS),
      TICK_MS,
    )
    return () => window.clearInterval(timer)
  }, [isPaused, isFinished])

  return (
    <div className="walkthrough">
      <div className="story-grid">
        <div className="visual relative overflow-hidden">
          <LandingPhone step={step} />
        </div>
        <div className="story-copy" key={step}>
          <p className="kicker">Pila overview · 0{step + 1} / 04</p>
          <h3>{title}</h3>
          <p>{detail}</p>
          <Link className="text-link" to="/app">
            Try Pila <ArrowRight size={18} />
          </Link>
        </div>
      </div>
      <div className="player flex items-center gap-4">
        <button
          type="button"
          aria-label={isFinished ? 'Replay' : isPaused ? 'Play' : 'Pause'}
          onClick={() => {
            if (isFinished) setElapsed(0)
            setIsPaused(isFinished ? false : !isPaused)
          }}
        >
          {isFinished ? (
            <RotateCcw size={18} />
          ) : isPaused ? (
            <Play size={18} />
          ) : (
            <Pause size={18} />
          )}
        </button>
        <input
          aria-label="Overview playback"
          type="range"
          className="min-w-0 grow"
          max={TOTAL_MS}
          step={TICK_MS}
          value={elapsed}
          onChange={(e) => setElapsed(Number(e.target.value))}
        />
        <span>
          0:{String(Math.floor(elapsed / 1000)).padStart(2, '0')} / 0:28
        </span>
        <button
          type="button"
          aria-label="Previous scene"
          disabled={!step}
          onClick={() => setElapsed((step - 1) * SCENE_DURATION_MS)}
        >
          <ChevronLeft size={20} />
        </button>
        <button
          type="button"
          aria-label="Next scene"
          disabled={step === LAST_STEP}
          onClick={() => setElapsed((step + 1) * SCENE_DURATION_MS)}
        >
          <ChevronRight size={20} />
        </button>
      </div>
    </div>
  )
}
