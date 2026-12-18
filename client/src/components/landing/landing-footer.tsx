import { Link } from '@tanstack/react-router'
import { ArrowUp } from 'lucide-react'
import { LandingBrand } from './landing-brand'

export const LandingFooter = () => (
  <footer className="wrap flex flex-wrap items-center justify-between gap-6">
    <LandingBrand />
    <div className="footer-info flex flex-wrap items-center gap-x-6 gap-y-3">
      <Link to="/terms">Terms and Conditions</Link>
      <Link to="/privacy">Privacy Policy</Link>
      <a
        href="mailto:team@pila.cash"
        aria-label="Email support at team@pila.cash"
      >
        team@pila.cash
      </a>
    </div>
    <a className="inline-flex items-center gap-2" href="#overview">
      Back to top <ArrowUp size={16} />
    </a>
  </footer>
)
