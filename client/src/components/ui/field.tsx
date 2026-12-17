import type { ComponentProps, ReactNode } from 'react'
import { ErrorText, Hint, Label } from '#/components/ui/typography'
import { cn } from '#/lib/cn'

/** Shared look of `.inp`; both valid and invalid states keep a clear focus ring. */
const controlClass = (invalid: boolean): string =>
  cn(
    'min-h-[52px] w-full rounded-[14px] border py-[13px] pl-4 outline-none [transition:border-color_.15s,box-shadow_.15s]',
    invalid
      ? 'border-rd bg-[rgba(255,93,85,.06)] focus:border-rd focus:shadow-[0_0_0_4px_var(--color-rds)]'
      : 'border-ln2 bg-s2 focus:border-ac focus:shadow-[0_0_0_4px_var(--color-acs)]',
  )

type InvalidProp = { readonly invalid?: boolean }

export const TextInput = ({
  invalid = false,
  className,
  ...rest
}: ComponentProps<'input'> & InvalidProp) => (
  <input
    className={cn(controlClass(invalid), 'pr-4', className)}
    aria-invalid={invalid || undefined}
    {...rest}
  />
)

type TextAreaProps = ComponentProps<'textarea'> &
  InvalidProp & {
    /** Leaves room for a button inside the top-right corner. */
    readonly withAction?: boolean
  }

export const TextArea = ({
  invalid = false,
  withAction = false,
  className,
  ...rest
}: TextAreaProps) => (
  <textarea
    className={cn(
      controlClass(invalid),
      'min-h-[120px] resize-y font-mono leading-[1.45] break-all',
      withAction ? 'pr-[62px]' : 'pr-4',
      className,
    )}
    aria-invalid={invalid || undefined}
    {...rest}
  />
)

export const Select = ({
  invalid = false,
  className,
  ...rest
}: ComponentProps<'select'> & InvalidProp) => (
  <select
    className={cn(controlClass(invalid), 'select-chevron', className)}
    aria-invalid={invalid || undefined}
    {...rest}
  />
)

type FieldProps = {
  readonly id: string
  readonly label: string
  readonly error?: string
  readonly hint?: ReactNode
  readonly children: ReactNode
}

/** Label, control, inline error and optional hint (`.lab` + `.fld` + `.hint`). */
export const Field = ({ id, label, error, hint, children }: FieldProps) => (
  <>
    <Label htmlFor={id}>{label}</Label>
    <div>
      {children}
      {error ? (
        <ErrorText className="mx-0.5 mt-1.5 mb-0">{error}</ErrorText>
      ) : null}
    </div>
    {hint ? <Hint>{hint}</Hint> : null}
  </>
)
