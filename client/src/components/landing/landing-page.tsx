import { Link } from '@tanstack/react-router'

/** Placeholder until the real landing page is designed. `data-landing` opts out of the app's base styles. */
export const LandingPage = () => (
  <main data-landing>
    <p>Landing page coming soon.</p>
    <Link to="/app">Go to app</Link>
  </main>
)
