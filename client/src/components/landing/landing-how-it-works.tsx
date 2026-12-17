import { useState } from 'react'
import { Minus, Plus } from 'lucide-react'
import { LANDING_STEPS } from './landing-content'
import { LandingPhone } from './landing-phone'

export const LandingHowItWorks = () => {
  const [step, setStep] = useState(0)
  return (
    <section id="how-it-works" className="light">
      <div className="wrap section-pad two-column">
        <div className="visual relative overflow-hidden">
          <LandingPhone step={step} />
        </div>
        <div>
          <p className="kicker">How it works</p>
          <h2>
            One wallet.
            <br />
            Less work.
          </h2>
          <div className="steps">
            {LANDING_STEPS.map(({ title, detail, Icon }, index) => (
              <div key={title}>
                <button
                  type="button"
                  className="flex w-full items-center gap-4 text-left"
                  aria-expanded={step === index}
                  aria-controls={`detail-${index}`}
                  aria-disabled={step === index}
                  onClick={() => setStep(index)}
                >
                  <Icon size={23} strokeWidth={1.7} />
                  {title}
                  {step === index ? (
                    <Minus className="ml-auto" size={19} />
                  ) : (
                    <Plus className="ml-auto" size={19} />
                  )}
                </button>
                <p id={`detail-${index}`} hidden={step !== index}>
                  {detail}
                </p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  )
}
