import { useState } from 'react'
import { Link } from '@tanstack/react-router'
import {
  ArrowDown,
  ArrowRight,
  ArrowUpRight,
  Menu,
  Play,
  X,
} from 'lucide-react'
import { LandingBrand } from './landing-brand'
import { LANDING_NAVIGATION } from './landing-content'
import { LandingSound } from './landing-sound'

type LandingHeroProps = {
  readonly onWatch: () => void
}

export const LandingHero = ({ onWatch }: LandingHeroProps) => {
  const [isMenuOpen, setIsMenuOpen] = useState(false)
  return (
    <section id="overview" className="hero relative isolate flex flex-col">
      <div className="landscape absolute inset-0 -z-10" aria-hidden="true" />
      <header
        className="wrap relative z-10 flex items-center justify-between"
        onKeyDown={(e) => {
          if (e.key === 'Escape') setIsMenuOpen(false)
        }}
      >
        <LandingBrand />
        <nav
          id="main-nav"
          aria-label="Main"
          className={`main-nav ${isMenuOpen ? 'open' : ''}`}
        >
          {LANDING_NAVIGATION.map(([label, anchor]) => (
            <a key={anchor} href={anchor} onClick={() => setIsMenuOpen(false)}>
              {label}
            </a>
          ))}
        </nav>
        <div className="flex items-center gap-4">
          <Link to="/app" className="button header-cta">
            Try Pila <ArrowUpRight size={19} />
          </Link>
          <button
            type="button"
            className="menu-toggle hidden"
            onClick={() => setIsMenuOpen(!isMenuOpen)}
            aria-label={isMenuOpen ? 'Close menu' : 'Open menu'}
            aria-controls="main-nav"
            aria-expanded={isMenuOpen}
          >
            {isMenuOpen ? <X /> : <Menu />}
          </button>
        </div>
      </header>
      <div className="wrap hero-main flex flex-1 flex-col items-start justify-center">
        <span className="status inline-flex items-center">
          <i />
          Live on testnet
        </span>
        <h1>
          Pay anywhere.
          <br />
          Even offline<span>.</span>
        </h1>
        <p>
          A simple wallet to hold, send, spend, and withdraw Fiber Network
          tokens from any device.
        </p>
        <div className="hero-actions flex items-center">
          <Link to="/app" className="button primary">
            Try Pila <ArrowRight size={21} />
          </Link>
          <button
            type="button"
            className="watch inline-flex items-center"
            onClick={onWatch}
          >
            <span className="circle">
              <Play size={15} fill="currentColor" strokeWidth={1.6} />
            </span>
            Watch overview
          </button>
        </div>
      </div>
      <div className="wrap hero-controls flex items-center justify-between">
        <a className="inline-flex items-center gap-3" href="#how-it-works">
          <span className="circle">
            <ArrowDown size={17} />
          </span>
          Scroll to explore
        </a>
        <LandingSound />
      </div>
    </section>
  )
}
