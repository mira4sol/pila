import { useEffect, useLayoutEffect, useRef } from 'react'
import type {
  ChangeEvent,
  ClipboardEvent,
  FocusEvent,
  KeyboardEvent,
} from 'react'
import { cn } from '#/lib/cn'

type OtpInputProps = {
  /** Digits typed so far, always filled from the first box. */
  readonly value: string
  readonly onChange: (value: string) => void
  /** Called once the last box is filled, e.g. to submit. */
  readonly onComplete?: (code: string) => void
  readonly length?: number
  readonly disabled?: boolean
  readonly invalid?: boolean
  readonly autoFocus?: boolean
  /** id of the text describing the boxes (hint or error). */
  readonly describedBy?: string
}

const digitsOf = (text: string): string => text.replace(/\D/g, '')

/**
 * One box per digit. Typing moves forward, Backspace moves back, arrows move
 * between boxes, and a pasted or autofilled code spreads across every box.
 */
export const OtpInput = ({
  value,
  onChange,
  onComplete,
  length = 6,
  disabled = false,
  invalid = false,
  autoFocus = false,
  describedBy,
}: OtpInputProps) => {
  const boxes = useRef<(HTMLInputElement | null)[]>([])
  // Focus moves inside the same event as a change, before the parent
  // re-renders, so handlers read the latest code from here, not from props.
  const latest = useRef(value)
  useLayoutEffect(() => {
    latest.current = value
  }, [value])
  const code = () => latest.current

  const update = (next: string) => {
    latest.current = next
    onChange(next)
  }

  const focusBox = (index: number) => {
    const box = boxes.current[Math.max(0, Math.min(index, length - 1))]
    box?.focus()
    box?.select()
  }

  useEffect(() => {
    if (!autoFocus || disabled) return
    const first = boxes.current[0]
    first?.focus()
    first?.select()
  }, [autoFocus, disabled])

  /** Writes digits starting at a box, then moves focus past them. */
  const fill = (start: number, digits: string) => {
    if (!digits) return
    const before = code()
    const next = (
      before.slice(0, start) +
      digits +
      before.slice(start + digits.length)
    ).slice(0, length)
    update(next)
    focusBox(start + digits.length)
    if (next.length === length && next !== before) onComplete?.(next)
  }

  /** Clears one box; later digits shift back so the code stays contiguous. */
  const clear = (index: number) => {
    const before = code()
    update(before.slice(0, index) + before.slice(index + 1))
    focusBox(index)
  }

  const handleChange =
    (index: number) => (e: ChangeEvent<HTMLInputElement>) => {
      const typed = digitsOf(e.currentTarget.value)
      if (!typed) return
      // A whole code (SMS/email autofill) always starts at the first box.
      if (typed.length >= length) {
        fill(0, typed.slice(0, length))
        return
      }
      // If the old digit was not selected, keep only the new keystroke.
      const current = code().charAt(index)
      const digits =
        current && typed.length === 2
          ? typed.replace(current, '') || current
          : typed
      fill(index, digits)
    }

  const handlePaste =
    (index: number) => (e: ClipboardEvent<HTMLInputElement>) => {
      e.preventDefault()
      const pasted = digitsOf(e.clipboardData.getData('text'))
      if (!pasted) return
      // A full code fills every box; a partial one continues from here.
      if (pasted.length >= length) fill(0, pasted.slice(0, length))
      else fill(Math.min(index, code().length), pasted)
    }

  const handleKeyDown =
    (index: number) => (e: KeyboardEvent<HTMLInputElement>) => {
      switch (e.key) {
        case 'Backspace':
          e.preventDefault()
          if (code().charAt(index)) clear(index)
          else if (index > 0) clear(index - 1)
          break
        case 'Delete':
          e.preventDefault()
          if (code().charAt(index)) clear(index)
          break
        case 'ArrowLeft':
          e.preventDefault()
          focusBox(index - 1)
          break
        case 'ArrowRight':
          e.preventDefault()
          focusBox(Math.min(index + 1, code().length))
          break
        case 'Home':
          e.preventDefault()
          focusBox(0)
          break
        case 'End':
          e.preventDefault()
          focusBox(code().length)
          break
        case 'Enter':
          e.preventDefault()
          e.currentTarget.form?.requestSubmit()
          break
      }
    }

  /** Boxes fill in order: focusing past the next empty box jumps back to it. */
  const handleFocus = (index: number) => (e: FocusEvent<HTMLInputElement>) => {
    if (index > code().length) focusBox(code().length)
    else e.currentTarget.select()
  }

  return (
    <div
      role="group"
      aria-label="Verification code"
      aria-describedby={describedBy}
      className={cn('grid gap-2 dt:gap-2.5', invalid && 'animate-shake')}
      style={{ gridTemplateColumns: `repeat(${length}, minmax(0, 1fr))` }}
    >
      {Array.from({ length }, (_, index) => {
        const digit = value.charAt(index)
        return (
          <input
            key={index}
            ref={(el) => {
              boxes.current[index] = el
            }}
            type="text"
            inputMode="numeric"
            enterKeyHint={index === length - 1 ? 'done' : 'next'}
            pattern="[0-9]*"
            autoComplete={index === 0 ? 'one-time-code' : 'off'}
            autoFocus={autoFocus && index === 0}
            aria-label={`Digit ${index + 1} of ${length}`}
            aria-invalid={invalid || undefined}
            disabled={disabled}
            value={digit}
            onChange={handleChange(index)}
            onPaste={handlePaste(index)}
            onKeyDown={handleKeyDown(index)}
            onFocus={handleFocus(index)}
            onClick={(e) => e.currentTarget.select()}
            className={cn(
              'h-14 w-full min-w-0 rounded-[14px] border text-center font-mono text-[22px] font-semibold caret-ac outline-none [transition:border-color_.15s,box-shadow_.15s,background_.15s] disabled:opacity-60 dt:h-[60px] dt:text-[24px]',
              invalid
                ? 'border-rd bg-[rgba(255,93,85,.06)] text-rd focus:border-rd focus:shadow-[0_0_0_4px_var(--color-rds)]'
                : digit
                  ? 'border-ln2 bg-s3 focus:border-ac focus:shadow-[0_0_0_4px_var(--color-acs)]'
                  : 'border-ln2 bg-s2 focus:border-ac focus:shadow-[0_0_0_4px_var(--color-acs)]',
            )}
          />
        )
      })}
    </div>
  )
}
