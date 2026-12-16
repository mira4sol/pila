import { cn } from '#/lib/cn'

/** Pulsing placeholder block shown while data loads; size it with classes. */
export const Skeleton = ({ className }: { readonly className?: string }) => (
  <span
    aria-hidden="true"
    className={cn(
      'block animate-pulse rounded-lg bg-s3 motion-reduce:animate-none',
      className,
    )}
  />
)

/** Screen-reader text for a loading region. */
export const LoadingLabel = ({ children }: { readonly children: string }) => (
  <span role="status" className="sr-only">
    {children}
  </span>
)
