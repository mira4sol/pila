import { useEffect, useRef, useState } from 'react'
import type { FormEvent, KeyboardEvent } from 'react'
import { AuthHeading } from '#/components/auth/auth-heading'
import { TermsNote } from '#/components/auth/terms-note'
import { Button } from '#/components/ui/button'
import { TextInput } from '#/components/ui/field'
import { Icon } from '#/components/ui/icon'
import { Spinner } from '#/components/ui/spinner'
import { ErrorText, Label } from '#/components/ui/typography'
import { requestSignInCode } from '#/lib/auth'
import { errorMessage } from '#/lib/http-client'
import { isValidEmail } from '#/lib/validation'

type EmailStepProps = {
  readonly initialEmail: string
  /** Called once the code has been sent. */
  readonly onCodeSent: (email: string) => void
}

/** Step 1: one email field for both new and returning users. */
export const EmailStep = ({ initialEmail, onCodeSent }: EmailStepProps) => {
  const inputRef = useRef<HTMLInputElement>(null)
  const [email, setEmail] = useState(initialEmail)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  const submitEmail = async (rawValue: string): Promise<void> => {
    if (busy) return
    const value = rawValue.trim().toLowerCase()
    if (value !== email) setEmail(value)
    if (!value) {
      setError('Enter your email address.')
      inputRef.current?.focus()
      return
    }
    if (!isValidEmail(value)) {
      setError('That doesn’t look like an email address.')
      inputRef.current?.focus()
      return
    }
    setBusy(true)
    try {
      await requestSignInCode(value)
      onCodeSent(value)
    } catch (cause) {
      // Server messages (rate limit, bad email) are written for people.
      setError(
        errorMessage(cause, 'We couldn’t send a code just now. Try again.'),
      )
      setBusy(false)
      inputRef.current?.focus()
    }
  }

  const handleSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    void submitEmail(inputRef.current?.value ?? email)
  }

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter' || e.nativeEvent.isComposing) return
    e.preventDefault()
    void submitEmail(e.currentTarget.value)
  }

  return (
    <form noValidate onSubmit={handleSubmit} aria-busy={busy || undefined}>
      <AuthHeading
        title="Welcome to Pila"
        subtitle="Log in or create your wallet with your email. We’ll send you a 6-digit code, no password needed."
      />
      <Label htmlFor="auth-email">Email</Label>
      <div className="relative">
        <TextInput
          ref={inputRef}
          id="auth-email"
          name="email"
          type="email"
          inputMode="email"
          autoComplete="email"
          enterKeyHint="send"
          required
          aria-required="true"
          spellCheck={false}
          autoFocus
          placeholder="you@example.com"
          value={email}
          invalid={Boolean(error)}
          // readOnly, not disabled, so focus stays put while sending.
          readOnly={busy}
          aria-describedby={error ? 'auth-email-error' : undefined}
          aria-errormessage={error ? 'auth-email-error' : undefined}
          onChange={(e) => {
            setEmail(e.currentTarget.value)
            if (error) setError('')
          }}
          onKeyDown={handleKeyDown}
          className="pr-12"
        />
        <Icon
          name="mail"
          className="pointer-events-none absolute top-1/2 right-4 size-5 -translate-y-1/2 text-mu"
        />
      </div>
      {error ? (
        <ErrorText id="auth-email-error" className="mx-0.5 mt-1.5 mb-0">
          {error}
        </ErrorText>
      ) : null}
      <Button
        type="submit"
        wide
        className="mt-5"
        disabled={busy}
        aria-busy={busy || undefined}
      >
        {busy ? (
          <>
            <Spinner size="sm" />
            Sending code…
          </>
        ) : (
          <>
            Continue with email
            <Icon name="arrow" className="size-[18px]" />
          </>
        )}
      </Button>
      <TermsNote />
    </form>
  )
}
