import type { MouseEvent, ReactNode } from 'react'

/** Placeholder until the legal pages exist: the links go nowhere. */
const stay = (e: MouseEvent<HTMLAnchorElement>) => e.preventDefault()

const LegalLink = ({
  href,
  children,
}: {
  readonly href: string
  readonly children: ReactNode
}) => (
  <a
    href={href}
    onClick={stay}
    className="font-semibold text-tx underline decoration-ln2 underline-offset-[3px] [transition:color_.15s,text-decoration-color_.15s] hover:text-ac hover:decoration-ac"
  >
    {children}
  </a>
)

export const TermsNote = () => (
  <p className="mt-5 text-center text-[13px] leading-normal text-mu">
    By continuing, you agree to Pila&rsquo;s{' '}
    <LegalLink href="#terms">Terms of Service</LegalLink> and{' '}
    <LegalLink href="#privacy">Privacy Policy</LegalLink>.
  </p>
)
