import { AuthHeading } from '#/components/auth/auth-heading'
import { Button } from '#/components/ui/button'
import { Icon } from '#/components/ui/icon'
import { OtpInput } from '#/components/ui/otp-input'
import { Spinner } from '#/components/ui/spinner'
import { useCountdown } from '#/hooks/use-countdown'
import {
  OTP_LENGTH,
  RESEND_SECONDS,
  requestSignInCode,
  verifySignInCode,
} from '#/lib/auth'
import { countdown } from '#/lib/format'
import { ApiError, errorMessage } from '#/lib/http-client'
import { parseAdminRedirect, parsePaymentRedirect } from '#/lib/payment-link'
import { completeSignIn, notify } from '#/stores/actions'
import { useNavigate } from '@tanstack/react-router'
import type { FormEvent } from 'react'
import { useState } from 'react'

type Status = 'idle' | 'verifying' | 'error' | 'incomplete' | 'success'

/** Pause on the success state so the check is seen before the wallet opens. */
const SUCCESS_PAUSE_MS = 600

type OtpStepProps = {
  readonly email: string
  readonly redirectTo?: string
  readonly onChangeEmail: () => void
}

const StatusLine = ({ status }: { readonly status: Status }) => {
  switch (status) {
    case 'verifying':
      return (
        <span className="inline-flex items-center gap-2 text-mu">
          <Spinner size="xs" />
          Checking your code…
        </span>
      )
    case 'success':
      return (
        <span className="inline-flex items-center gap-1.5 font-semibold text-gn">
          <Icon name="check" className="size-4" strokeWidth={2.6} />
          Verified. Opening your wallet…
        </span>
      )
    case 'error':
      return (
        <span className="text-rd" role="alert">
          That code isn’t right. Check your email and try again.
        </span>
      )
    case 'incomplete':
      return (
        <span className="text-rd" role="alert">
          Enter all {OTP_LENGTH} digits from your email.
        </span>
      )
    case 'idle':
      return null
  }
}

type ResendRowProps = {
  readonly email: string
  /** Called after a new code is sent, to reset the boxes. */
  readonly onResent: () => void
}

const ResendRow = ({ email, onResent }: ResendRowProps) => {
  const { done, deadline, now, restart } = useCountdown(RESEND_SECONDS)
  const [busy, setBusy] = useState(false)

  const resend = async () => {
    setBusy(true)
    try {
      await requestSignInCode(email)
      restart()
      onResent()
      notify(`We sent a new code to ${email}`)
    } catch (error) {
      notify(errorMessage(error, 'We couldn’t send a new code. Try again.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <p className="mt-6 text-center text-[14px] text-mu">
      Didn’t get it? Check your spam folder or{' '}
      {done ? (
        <button
          type="button"
          onClick={() => void resend()}
          disabled={busy}
          className="font-semibold text-ac disabled:opacity-60"
        >
          {busy ? 'sending…' : 'resend the code'}
        </button>
      ) : (
        <span className="whitespace-nowrap">
          resend in{' '}
          <span className="font-mono font-semibold text-tx tabular-nums">
            {countdown(deadline, now)}
          </span>
        </span>
      )}
      .
    </p>
  )
}

/** Step 2: the emailed code. The last digit submits on its own. */
export const OtpStep = ({ email, redirectTo, onChangeEmail }: OtpStepProps) => {
  const navigate = useNavigate()
  const [code, setCode] = useState('')
  const [status, setStatus] = useState<Status>('idle')
  // Bumped on a wrong code or a resend: remounts the boxes, which replays
  // the shake (on errors) and puts focus back in the first box.
  const [attempt, setAttempt] = useState(0)
  const working = status === 'verifying' || status === 'success'

  const verify = async (value: string) => {
    if (working || value.length !== OTP_LENGTH) return
    setStatus('verifying')
    try {
      const session = await verifySignInCode(email, value)
      setStatus('success')
      setTimeout(() => {
        completeSignIn(session)
        const target = parsePaymentRedirect(redirectTo)
        if (target) {
          void navigate({
            to: '/payment/$shortId',
            params: { shortId: target.shortId },
            replace: true,
          })
          return
        }
        const adminPath = parseAdminRedirect(redirectTo)
        if (adminPath && session.user.role === 'admin') {
          void navigate({ to: adminPath, replace: true })
          return
        }
        void navigate({ to: '/app', replace: true })
      }, SUCCESS_PAUSE_MS)
    } catch (error) {
      // 401 is a wrong or expired code; anything else (rate limit, network)
      // isn't the code's fault, so say what happened and keep the digits.
      if (error instanceof ApiError && error.status === 401) {
        setStatus('error')
        setCode('')
        setAttempt((n) => n + 1)
        return
      }
      setStatus('idle')
      notify(errorMessage(error))
    }
  }

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (working) return
    if (code.length !== OTP_LENGTH) {
      setStatus('incomplete')
      return
    }
    void verify(code)
  }

  return (
    <form noValidate onSubmit={submit}>
      <button
        type="button"
        onClick={onChangeEmail}
        disabled={working}
        className="-ml-1 mb-5 inline-flex min-h-10 items-center gap-1.5 rounded-full pr-3 pl-1 text-[14px] font-semibold text-mu [transition:color_.15s] hover:text-tx disabled:opacity-50"
      >
        <Icon name="back" className="size-[18px]" />
        Use a different email
      </button>
      <AuthHeading
        title="Check your email"
        subtitle={
          <>
            Enter the 6-digit code we sent to{' '}
            <b className="font-semibold wrap-anywhere text-tx">{email}</b>.
          </>
        }
      />
      <OtpInput
        key={attempt}
        value={code}
        length={OTP_LENGTH}
        autoFocus
        disabled={working}
        invalid={
          status === 'incomplete' ||
          (status === 'error' && attempt > 0 && !code)
        }
        describedBy="otp-status"
        onChange={(value) => {
          setCode(value)
          if (status === 'error' || status === 'incomplete') setStatus('idle')
        }}
        onComplete={(value) => void verify(value)}
      />
      <div
        id="otp-status"
        aria-live="polite"
        className="mt-3 min-h-[22px] text-center text-[14px]"
      >
        <StatusLine status={status} />
      </div>
      <Button
        type="submit"
        wide
        className="mt-4"
        disabled={working || code.length !== OTP_LENGTH}
        aria-busy={status === 'verifying' || undefined}
      >
        {status === 'verifying' ? (
          <>
            <Spinner size="sm" />
            Verifying…
          </>
        ) : (
          'Verify and continue'
        )}
      </Button>
      <ResendRow
        email={email}
        onResent={() => {
          setCode('')
          setStatus('idle')
          setAttempt((n) => n + 1)
        }}
      />
    </form>
  )
}
