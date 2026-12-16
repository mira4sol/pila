type ClassValue = string | false | null | undefined | 0

/** Joins truthy class names. */
export const cn = (...classes: readonly ClassValue[]): string =>
  classes.filter(Boolean).join(' ')
