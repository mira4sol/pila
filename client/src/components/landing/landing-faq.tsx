import { Plus } from 'lucide-react'
import { LANDING_QUESTIONS } from './landing-content'

export const LandingFaq = () => (
  <section className="light" id="faq">
    <div className="wrap two-column section-pad">
      <div>
        <p className="kicker">FAQ</p>
        <h2>
          Questions
          <br />
          about Pila?
        </h2>
      </div>
      <div className="questions">
        {LANDING_QUESTIONS.map(({ question, answer, link }) => (
          <details key={question} name="faq">
            <summary className="flex items-center justify-between gap-4">
              {question}
              <Plus size={20} />
            </summary>
            <p>
              {answer}
              {link && (
                <>
                  ,{' '}
                  <a href={link.href} target="_blank" rel="noopener noreferrer">
                    {link.label}
                  </a>
                  .
                </>
              )}
            </p>
          </details>
        ))}
      </div>
    </div>
  </section>
)
