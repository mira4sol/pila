import { useState } from 'react'
import { AuthIllustration } from '#/components/auth/auth-illustration'
import { EmailStep } from '#/components/auth/email-step'
import { OtpStep } from '#/components/auth/otp-step'
import { PilaMark } from '#/components/brand/pila-mark'
import { Icon } from '#/components/ui/icon'

type Step =
  { readonly name: 'email' } | { readonly name: 'code'; readonly email: string }

type AuthPageProps = {
  /** Safe internal path to return to after signing in (e.g. a payment link). */
  readonly redirectTo?: string
}

/** Passwordless sign-in: email, then the emailed code, then the wallet. */
export const AuthPage = ({ redirectTo }: AuthPageProps) => {
  const [step, setStep] = useState<Step>({ name: 'email' })
  // Kept across steps so "Use a different email" starts from what was typed.
  const [lastEmail, setLastEmail] = useState('')

  return (
    <div className="relative min-h-dvh overflow-hidden bg-bg dt:grid dt:place-items-center dt:p-6">
      <title>
        {step.name === 'email' ? 'Log in · Pila' : 'Enter your code · Pila'}
      </title>
      {/* Phones get a warm glow instead of the illustration. */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-48 left-1/2 h-96 w-[640px] -translate-x-1/2 bg-[radial-gradient(closest-side,rgba(245,151,58,.16),transparent)] dt:hidden"
      />
      <div className="relative mx-auto flex min-h-dvh w-full max-w-[1200px] dt:grid dt:min-h-[min(780px,calc(100dvh-48px))] dt:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] dt:gap-3 dt:rounded-[32px] dt:border dt:border-ln dt:bg-s1 dt:p-3 dt:shadow-[0_40px_120px_rgba(0,0,0,.55)]">
        <div className="flex w-full flex-col px-5 pt-[max(20px,env(safe-area-inset-top))] pb-[max(20px,env(safe-area-inset-bottom))] dt:px-12 dt:py-9">
          <header className="flex items-center gap-2.5">
            <PilaMark className="size-8" />
            <span className="text-[20px] font-bold tracking-[-.02em]">
              Pila
            </span>
          </header>
          <main aria-label="Sign in" className="flex flex-1 items-center py-10">
            <div
              key={step.name}
              className="mx-auto w-full max-w-[400px] animate-fade-up"
            >
              {step.name === 'email' ? (
                <EmailStep
                  initialEmail={lastEmail}
                  onCodeSent={(email) => {
                    setLastEmail(email)
                    setStep({ name: 'code', email })
                  }}
                />
              ) : (
                <OtpStep
                  email={step.email}
                  redirectTo={redirectTo}
                  onChangeEmail={() => setStep({ name: 'email' })}
                />
              )}
            </div>
          </main>
          <footer className="flex items-center justify-center gap-1.5 text-[12px] text-mu">
            <Icon name="lock" className="size-3.5" />
            Custodial wallet secured by Pila on the Fiber Network
          </footer>
        </div>
        <AuthIllustration className="hidden dt:flex" />
      </div>
    </div>
  )
}
