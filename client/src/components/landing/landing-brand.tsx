import { LANDING_LOGO_SRC } from './landing-content'

export const LandingBrand = () => (
  <a
    className="brand inline-flex items-center"
    href="#overview"
    aria-label="Pila home"
  >
    <img src={LANDING_LOGO_SRC} alt="" width="31" height="34" />
    Pila
  </a>
)
