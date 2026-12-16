import { PATTERNS } from '#/lib/constants'

export const isValidEmail = (value: string): boolean =>
  PATTERNS.email.test(value.trim())
