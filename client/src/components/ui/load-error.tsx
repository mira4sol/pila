import { LinkButton } from '#/components/ui/button'

type LoadErrorProps = {
  readonly message: string
  readonly onRetry: () => void
}

/** A list that failed to load, with a way to try again. */
export const LoadError = ({ message, onRetry }: LoadErrorProps) => (
  <div role="alert" className="px-4 py-7 text-center text-[14px] text-mu">
    <p className="m-0">{message}</p>
    <LinkButton className="mt-1" onClick={onRetry}>
      Try again
    </LinkButton>
  </div>
)
