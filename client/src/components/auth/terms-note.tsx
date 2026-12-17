const LegalTerm = ({ children }: { readonly children: string }) => (
  <span className="font-semibold text-tx underline decoration-ln2 underline-offset-[3px]">
    {children}
  </span>
)

/** Legal notice shown under the sign-in button (non-interactive until legal pages exist). */
export const TermsNote = () => (
  <p className="mt-5 text-center text-[13px] leading-normal text-mu">
    By continuing, you agree to Pila&rsquo;s{' '}
    <LegalTerm>Terms of Service</LegalTerm> and{' '}
    <LegalTerm>Privacy Policy</LegalTerm>.
  </p>
)
