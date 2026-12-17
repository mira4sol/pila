import { useState } from 'react'
import { LandingFaq } from './landing-faq'
import { LandingFees } from './landing-fees'
import { LandingFooter } from './landing-footer'
import { LandingHero } from './landing-hero'
import { LandingHowItWorks } from './landing-how-it-works'
import { LandingModal } from './landing-modal'
import { LandingWalkthrough } from './landing-walkthrough'
import './landing.css'

/** The marketing page at `/`. `data-landing` opts out of the app's base styles (see landing.css). */
export const LandingPage = () => {
  const [isOverviewOpen, setIsOverviewOpen] = useState(false)
  return (
    <div data-landing>
      <main>
        <LandingHero onWatch={() => setIsOverviewOpen(true)} />
        <LandingHowItWorks />
        <LandingFees />
        <LandingFaq />
      </main>
      <LandingFooter />
      {isOverviewOpen && (
        <LandingModal
          label="Pila overview"
          onClose={() => setIsOverviewOpen(false)}
        >
          <LandingWalkthrough />
        </LandingModal>
      )}
    </div>
  )
}
