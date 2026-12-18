import { Link } from '@tanstack/react-router'

const LegalLink = ({
  to,
  children,
}: {
  readonly to: '/terms' | '/privacy'
  readonly children: string
}) => (
  <Link
    to={to}
    className="font-semibold text-tx underline decoration-ln2 underline-offset-[3px] hover:text-ac hover:decoration-ac"
  >
    {children}
  </Link>
)

/** Legal notice shown under the sign-in button. */
export const TermsNote = () => (
  <p className="mt-5 text-center text-[13px] leading-normal text-mu">
    By continuing, you agree to Pila&rsquo;s{' '}
    <LegalLink to="/terms">Terms and Conditions</LegalLink> and{' '}
    <LegalLink to="/privacy">Privacy Policy</LegalLink>.
  </p>
)
